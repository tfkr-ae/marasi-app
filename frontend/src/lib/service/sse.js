// An EventSource-like reader of a Server-Sent Events stream over `fetch`, so
// it can send `Authorization: Bearer`, which a native EventSource can't.
//
//   const EventSource = createFetchEventSource(fetch);
//   const source = new EventSource(url, { headers });
//   source.onopen = () => …;          // the service answered 2xx
//   source.onerror = ({ status }) => …; // refused (status set), failed or ended
//   source.addEventListener("log.added", ({ type, data, lastEventId }) => …); // data: text
//   source.lastEventId                // the last `id:` read, "" before one
//   source.close();                   // stops, with no onerror
//
// It never reconnects: onerror fires once and the source is closed. It reads
// `event:`, `data:` and `id:` lines, dispatches on a blank line, and skips
// comments (`: connected`, `: heartbeat`). As in a native EventSource, an
// event without an `id:` keeps the last one (Marasi's `stream.dropped` has
// none), and lastEventId moves even for events nobody listens to. Marasi
// sends no `retry:`.
//
// An idle watchdog bounds silence on an open stream (Marasi sends `: heartbeat`
// every 15 s, so 40 s tolerates a delayed packet while detecting a silently
// dead TCP socket) and a connect timeout bounds waiting for initial headers.
// Every non-empty chunk from the stream—including comments—resets the idle
// timer before comments are skipped.

export const DEFAULT_SSE_IDLE_TIMEOUT_MS = 40_000;
export const DEFAULT_SSE_CONNECT_TIMEOUT_MS = 15_000;

export function createFetchEventSource(
  fetch,
  {
    idleTimeoutMs: defaultIdleTimeoutMs = DEFAULT_SSE_IDLE_TIMEOUT_MS,
    connectTimeoutMs: defaultConnectTimeoutMs = DEFAULT_SSE_CONNECT_TIMEOUT_MS,
  } = {},
) {
  return class FetchEventSource {
    constructor(
      url,
      {
        headers = {},
        idleTimeoutMs = defaultIdleTimeoutMs,
        connectTimeoutMs = defaultConnectTimeoutMs,
      } = {},
    ) {
      this.url = url;
      this.onopen = null;
      this.onerror = null;
      this.listeners = new Map();
      this.closed = false;
      this.lastEventId = "";
      this.abort = new AbortController();
      this.idleTimeoutMs = idleTimeoutMs;
      this.connectTimeoutMs = connectTimeoutMs;
      this.watchdogTimer = null;
      this.reader = null;
      this.run(headers);
    }

    clearWatchdog() {
      if (this.watchdogTimer !== null) {
        clearTimeout(this.watchdogTimer);
        this.watchdogTimer = null;
      }
    }

    armWatchdog(ms) {
      this.clearWatchdog();
      if (this.closed || !(ms > 0)) return;
      this.watchdogTimer = setTimeout(() => {
        this.watchdogTimer = null;
        this.fail();
      }, ms);
    }

    cancelReader() {
      const reader = this.reader;
      this.reader = null;
      if (reader) reader.cancel().catch(() => {});
    }

    addEventListener(type, listener) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(listener);
    }

    close() {
      if (this.closed) return;
      this.closed = true;
      this.clearWatchdog();
      this.abort.abort();
      this.cancelReader();
    }

    fail(status = null) {
      if (this.closed) return;
      this.closed = true;
      this.clearWatchdog();
      this.abort.abort();
      this.cancelReader();
      this.onerror?.({ type: "error", status });
    }

    dispatch(type, data, lastEventId) {
      this.lastEventId = lastEventId;
      for (const listener of this.listeners.get(type) ?? []) listener({ type, data, lastEventId });
    }

    async run(headers) {
      let response;
      this.armWatchdog(this.connectTimeoutMs);
      try {
        response = await fetch(this.url, {
          headers: { Accept: "text/event-stream", ...headers },
          signal: this.abort.signal,
          cache: "no-store",
        });
      } catch {
        this.fail();
        return;
      }
      if (this.closed) {
        this.clearWatchdog();
        return;
      }
      if (!response.ok || !response.body) {
        this.fail(response.status);
        return;
      }
      this.clearWatchdog();
      this.onopen?.({ type: "open" });
      if (this.closed) return;
      this.armWatchdog(this.idleTimeoutMs);
      const reader = response.body.getReader();
      this.reader = reader;
      const decoder = new TextDecoder();
      let buffer = "";
      let type = "message";
      let data = [];
      let id = "";
      try {
        while (!this.closed) {
          const { value, done } = await reader.read();
          if (done) break;
          if (value && value.byteLength > 0) this.armWatchdog(this.idleTimeoutMs);
          const prevLen = buffer.length;
          const chunk = decoder.decode(value, { stream: true });
          if (!chunk) continue;
          buffer += chunk;
          const len = buffer.length;
          // Only scan from where the new chunk began (backing up 1 char if the
          // previous chunk ended with \r) so multi-chunk lines stay O(N).
          let searchAt = prevLen > 0 && buffer.charCodeAt(prevLen - 1) === 13 ? prevLen - 1 : prevLen;
          let pos = 0;
          let nextCR = buffer.indexOf("\r", searchAt);
          while (pos < len) {
            const from = Math.max(pos, searchAt);
            const nextLF = buffer.indexOf("\n", from);
            if (nextCR >= 0 && nextCR < from) nextCR = buffer.indexOf("\r", from);
            let end;
            let isCR = false;
            if (nextLF >= 0 && (nextCR < 0 || nextLF < nextCR)) {
              end = nextLF;
            } else if (nextCR >= 0) {
              end = nextCR;
              isCR = true;
            } else {
              break;
            }
            // A trailing \r may be the first half of a \r\n split across chunks.
            if (isCR && end === len - 1) break;
            const line = buffer.slice(pos, end);
            pos = end + (isCR && end + 1 === nextLF ? 2 : 1);
            searchAt = pos;
            if (line === "") {
              if (data.length) this.dispatch(type, data.length === 1 ? data[0] : data.join("\n"), id);
              type = "message";
              data = [];
              continue;
            }
            if (line.charCodeAt(0) === 58 /* ':' */) continue;
            const colon = line.indexOf(":");
            const field = colon < 0 ? line : line.slice(0, colon);
            let fieldValue = "";
            if (colon >= 0) {
              const start = line.charCodeAt(colon + 1) === 32 /* ' ' */ ? colon + 2 : colon + 1;
              fieldValue = line.slice(start);
            }
            if (field === "event") type = fieldValue;
            else if (field === "data") data.push(fieldValue);
            else if (field === "id" && !fieldValue.includes("\0")) id = fieldValue;
          }
          if (pos === len) {
            buffer = "";
          } else if (pos > 0) {
            buffer = buffer.slice(pos);
          }
        }
      } catch {
        // A network failure or close(): fail() reports only the former.
      } finally {
        this.clearWatchdog();
        if (this.reader === reader) this.reader = null;
      }
      this.fail();
    }
  };
}
