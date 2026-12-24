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

export function createFetchEventSource(fetch) {
  return class FetchEventSource {
    constructor(url, { headers = {} } = {}) {
      this.url = url;
      this.onopen = null;
      this.onerror = null;
      this.listeners = new Map();
      this.closed = false;
      this.lastEventId = "";
      this.abort = new AbortController();
      this.run(headers);
    }

    addEventListener(type, listener) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(listener);
    }

    removeEventListener(type, listener) {
      this.listeners.get(type)?.delete(listener);
    }

    close() {
      if (this.closed) return;
      this.closed = true;
      this.abort.abort();
    }

    fail(status = null) {
      if (this.closed) return;
      this.closed = true;
      this.abort.abort();
      this.onerror?.({ type: "error", status });
    }

    dispatch(type, data, lastEventId) {
      this.lastEventId = lastEventId;
      for (const listener of this.listeners.get(type) ?? []) listener({ type, data, lastEventId });
    }

    async run(headers) {
      let response;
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
      if (this.closed) return;
      if (!response.ok || !response.body) {
        this.fail(response.status);
        return;
      }
      this.onopen?.({ type: "open" });
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let type = "message";
      let data = [];
      let id = "";
      try {
        while (!this.closed) {
          const { value, done } = await reader.read();
          if (done) break;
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
      }
      this.fail();
    }
  };
}
