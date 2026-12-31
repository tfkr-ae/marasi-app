// EventSource-like transport backed by the desktop Go SSE fan-out hub
// (events_relay.go), so desktop windows on the same Marasi service share one
// upstream GET /events connection and pin zero WebView HTTP/1.1 sockets.
//
// Preserves the exact FetchEventSource contract (sse.js):
//   const source = new EventSource(url, { headers });
//   source.onopen = () => …;
//   source.onerror = ({ status }) => …;
//   source.addEventListener(type, ({ type, data, lastEventId }) => …);
//   source.lastEventId
//   source.close();
//
// Mobile (single window) and -tags server builds keep using FetchEventSource
// directly via createSwitchingEventSource.

export const SERVICE_EVENTS_CHANNEL = "service-events";

// Matches Go's errEventsRelayUnavailable in events_relay.go.
const isRelayUnavailable = (err) => /only available in desktop windows/i.test(String(err?.message ?? err));

function parseStreamTarget(url, headers) {
  let password = "";
  for (const [key, value] of Object.entries(headers ?? {})) {
    if (key.toLowerCase() === "authorization" && typeof value === "string") {
      if (/^Bearer /i.test(value)) password = value.slice(7);
      break;
    }
  }
  let eventsUrl = String(url ?? "");
  let lastEventId = "";
  try {
    const parsed = new URL(eventsUrl);
    lastEventId = parsed.searchParams.get("last_event_id") ?? "";
    parsed.searchParams.delete("last_event_id");
    eventsUrl = parsed.toString();
  } catch {
    // Let the Go binding reject an invalid URL so onerror fires consistently.
  }
  return { eventsUrl, password, lastEventId };
}

export function createRelayEventSource({ subscribe, unsubscribe, onEvent, eventName = SERVICE_EVENTS_CHANNEL }) {
  // Active subscriptions in this window keyed by subId, so stale events queued
  // in WebView IPC after close() or reconnect are ignored immediately.
  const active = new Map();
  let stopListening = null;
  let nextSeq = 0;
  const prefix = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  // Serialize subscribe/unsubscribe IPC calls per window so Go never observes
  // an unsubscribe overtaking the subscribe it was meant to cancel.
  let chain = Promise.resolve();

  function handleMessage(msg) {
    if (!msg || typeof msg !== "object") return;
    const sub = active.get(msg.subId);
    if (!sub || sub.closed) return;
    if (msg.kind === "open") {
      sub.onopen?.({ type: "open" });
    } else if (msg.kind === "frame") {
      sub.dispatch(msg.type || "message", msg.data ?? "", msg.lastEventId ?? "");
    } else if (msg.kind === "error") {
      sub.fail(msg.status ? msg.status : null);
    }
  }

  function ensureListening() {
    if (!stopListening) {
      stopListening = onEvent(eventName, handleMessage);
    }
  }

  function maybeStopListening() {
    if (active.size === 0 && stopListening) {
      const stop = stopListening;
      stopListening = null;
      stop?.();
    }
  }

  return class RelayEventSource {
    constructor(url, { headers = {} } = {}) {
      this.url = url;
      this.onopen = null;
      this.onerror = null;
      this.onunavailable = null;
      this.listeners = new Map();
      this.closed = false;
      this.lastEventId = "";
      this.subId = `${prefix}-${++nextSeq}`;
      this.sentSubscribe = false;

      const { eventsUrl, password, lastEventId } = parseStreamTarget(url, headers);
      active.set(this.subId, this);
      ensureListening();

      chain = chain.then(async () => {
        if (this.closed) return;
        this.sentSubscribe = true;
        try {
          await subscribe(this.subId, eventsUrl, password, lastEventId);
        } catch (err) {
          if (isRelayUnavailable(err) && this.onunavailable) {
            this.closed = true;
            active.delete(this.subId);
            maybeStopListening();
            this.onunavailable();
            return;
          }
          this.fail(null);
        }
      });
    }

    addEventListener(type, listener) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(listener);
    }

    dispatch(type, data, lastEventId) {
      this.lastEventId = lastEventId;
      for (const listener of this.listeners.get(type) ?? []) {
        listener({ type, data, lastEventId });
      }
    }

    fail(status = null) {
      if (this.closed) return;
      this.closed = true;
      active.delete(this.subId);
      maybeStopListening();
      this.onerror?.({ type: "error", status });
    }

    close() {
      if (this.closed) return;
      this.closed = true;
      active.delete(this.subId);
      maybeStopListening();
      const subId = this.subId;
      chain = chain.then(async () => {
        if (!this.sentSubscribe) return;
        try {
          await unsubscribe(subId);
        } catch {}
      });
    }
  };
}

/**
 * Picks RelayEventSource on desktop (where shouldRelay resolves true) and
 * FetchEventSource on mobile / -tags server builds, caching the answer once.
 */
export function createSwitchingEventSource({ shouldRelay, RelayEventSource, FetchEventSource }) {
  let decided = null;
  let pending = null;

  function resolveMode() {
    if (decided !== null) return Promise.resolve(decided);
    if (!pending) {
      pending = Promise.resolve()
        .then(() => shouldRelay())
        .then(Boolean)
        .catch(() => false)
        .then((value) => {
          decided = value;
          return value;
        });
    }
    return pending;
  }

  return class SwitchingEventSource {
    constructor(url, options = {}) {
      this.url = url;
      this.onopen = null;
      this.onerror = null;
      this.listeners = new Map();
      this.closed = false;
      this.inner = null;

      if (decided !== null) {
        this.attach(decided, url, options);
      } else {
        resolveMode().then((useRelay) => {
          if (!this.closed) this.attach(useRelay, url, options);
        });
      }
    }

    get lastEventId() {
      return this.inner ? this.inner.lastEventId : "";
    }

    attach(useRelay, url, options) {
      const Impl = useRelay ? RelayEventSource : FetchEventSource;
      const inner = new Impl(url, options);
      this.inner = inner;
      if (useRelay) {
        inner.onunavailable = () => {
          if (this.closed || this.inner !== inner) return;
          decided = false;
          this.attach(false, url, options);
        };
      }
      inner.onopen = (event) => {
        if (!this.closed && this.inner === inner) this.onopen?.(event);
      };
      inner.onerror = (event) => {
        if (!this.closed && this.inner === inner) this.onerror?.(event);
      };
      for (const [type, set] of this.listeners) {
        for (const listener of set) {
          inner.addEventListener(type, listener);
        }
      }
    }

    addEventListener(type, listener) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      const set = this.listeners.get(type);
      if (set.has(listener)) return;
      set.add(listener);
      if (this.inner) this.inner.addEventListener(type, listener);
    }

    close() {
      if (this.closed) return;
      this.closed = true;
      if (this.inner) this.inner.close();
    }
  };
}
