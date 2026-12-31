// Reconnect status probe resilient to silently dead pooled HTTP/1.1 sockets.
//
// When existing TCP connections die silently (laptop sleep, Wi-Fi/VPN change,
// NAT timeout without FIN/RST) while new connections work, browsers (Chromium
// and WebKit) keep up to 6 dead idle keep-alive sockets in their per-origin
// HTTP/1.1 pool. A single sequential GET /service/status probe burns the full
// 10 s timeout on dead socket #1, backs off, burns 10 s on #2, and so on for
// 100+ seconds before reaching a fresh socket.
//
// Strategy (total budget bounded by `timeout`, default 10 s):
//   1. Send 1 plain GET /service/status (reusing cached CORS preflight). On a
//      healthy network or fast refusal (401, ECONNREFUSED) this finishes in one
//      request with zero extra traffic.
//   2. If Wave 1 is still hanging after `hedgeDelayMs` (1.5 s), launch 5 more
//      concurrent probes (total 6 = browser HTTP/1.1 per-origin pool limit),
//      each with a distinct `?_probe=i` query so Chromium/WebKit cannot coalesce
//      CORS preflights behind Wave 1's hung socket.
//      - When 1..5 sockets were dead, a flush probe dials a fresh socket and
//        answers immediately; aborting the losing probes evicts all dead
//        sockets from the pool at once.
//      - When all 6 pool slots held dead sockets, aborting all 6 together after
//        `flushTimeoutMs` (2 s) empties the entire pool simultaneously.
//   3. If all 6 probes timed out (full-pool eviction) and budget remains, yield
//      briefly for the browser's network service to finish closing the aborted
//      sockets and send 1 final GET /service/status on a fresh socket for the
//      remaining timeout budget.
import { isAborted, isSuperseded, superseded } from "./errors.js";

export const RECONNECT_PROBE_POOL_SIZE = 6;
export const RECONNECT_PROBE_HEDGE_MS = 1_500;
export const RECONNECT_PROBE_FLUSH_MS = 2_000;
export const RECONNECT_PROBE_EVICT_SETTLE_MS = 50;

const isAuthRefusal = (err) => err?.code === "unauthorized" || err?.status === 401;
const isTerminalFailure = (err) => isAuthRefusal(err) || isSuperseded(err);

function waitMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function probeStatus(
  link,
  {
    timeout = 10_000,
    hedgeDelayMs = RECONNECT_PROBE_HEDGE_MS,
    flushTimeoutMs = RECONNECT_PROBE_FLUSH_MS,
    evictSettleMs = RECONNECT_PROBE_EVICT_SETTLE_MS,
    poolSize = RECONNECT_PROBE_POOL_SIZE,
  } = {},
) {
  const startedAt = Date.now();
  const remainingMs = () => Math.max(0, timeout - (Date.now() - startedAt));

  // If the caller's budget cannot fit a flush wave, fall back to one probe.
  if (poolSize <= 1 || timeout <= hedgeDelayMs) {
    return link.request("GET", "/service/status", { cache: "no-store", timeout });
  }

  const wave1Budget = Math.min(timeout, hedgeDelayMs + flushTimeoutMs);
  const controllers = new Set();
  const abortAll = (except = null) => {
    for (const ac of controllers) {
      if (ac !== except) ac.abort();
    }
    controllers.clear();
  };

  let hedgeTimer = null;
  const clearHedge = () => {
    if (hedgeTimer !== null) {
      clearTimeout(hedgeTimer);
      hedgeTimer = null;
    }
  };

  const waveResult = await new Promise((resolve) => {
    let settled = false;
    let pending = 0;
    let anyTimedOut = false;
    let lastError = null;

    const finish = (outcome) => {
      if (settled) return;
      settled = true;
      clearHedge();
      abortAll(outcome.winner ?? null);
      resolve(outcome);
    };

    const launch = (index, probeTimeoutMs) => {
      const ac = new AbortController();
      controllers.add(ac);
      pending++;
      link
        .request("GET", "/service/status", {
          query: index > 0 ? { _probe: index } : undefined,
          cache: "no-store",
          timeout: probeTimeoutMs,
          signal: ac.signal,
        })
        .then(
          (status) => finish({ ok: true, status, winner: ac }),
          (err) => {
            controllers.delete(ac);
            pending--;
            if (settled) return;
            if (isTerminalFailure(err)) {
              finish({ ok: false, error: err, terminal: true });
              return;
            }
            if (err?.code === "timeout") anyTimedOut = true;
            // Ignore self-triggered abort errors when recording the failure.
            if (!isAborted(err) || lastError === null) lastError = err;
            // If Wave 1 failed fast (e.g. ECONNREFUSED) before hedging started,
            // do not fan out flush probes against a down server.
            if (pending === 0) {
              finish({ ok: false, error: lastError, anyTimedOut });
            }
          },
        );
    };

    launch(0, wave1Budget);

    hedgeTimer = setTimeout(() => {
      hedgeTimer = null;
      if (settled) return;
      if (link.live && !link.live()) {
        finish({ ok: false, error: superseded("GET /service/status"), terminal: true });
        return;
      }
      const flushBudget = Math.min(flushTimeoutMs, remainingMs());
      if (flushBudget <= 0) return;
      for (let i = 1; i < poolSize; i++) {
        launch(i, flushBudget);
      }
    }, hedgeDelayMs);
  });

  if (waveResult.ok) return waveResult.status;
  if (waveResult.terminal || !waveResult.anyTimedOut) throw waveResult.error;

  // All 6 pool slots may have been dead keep-alive sockets and were just
  // aborted together. Yield briefly so the browser's network service finishes
  // closing them, then probe once on a fresh TCP socket with the remaining budget.
  if (link.live && !link.live()) throw superseded("GET /service/status");
  if (evictSettleMs > 0 && remainingMs() > evictSettleMs) {
    await waitMs(evictSettleMs);
  }
  if (link.live && !link.live()) throw superseded("GET /service/status");

  const finalBudget = remainingMs();
  if (finalBudget <= 0) throw waveResult.error;
  return link.request("GET", "/service/status", { cache: "no-store", timeout: finalBudget });
}
