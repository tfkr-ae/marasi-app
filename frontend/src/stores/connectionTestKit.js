// Shared helpers for the connection and service-update store tests:
// reducer runner, phase/microtask waiters, fake timers, fake EventSource,
// and route-table fetch stub.
import { initialConnection, reduce } from "./createConnectionStore.js";

export function runFrom(state, ...actions) {
  const steps = [];
  const refusals = [];
  for (const action of actions) {
    const next = reduce(state, action);
    if (next.refusal) refusals.push(next.refusal);
    state = next.state;
    steps.push(...next.steps);
  }
  return { state, steps, types: steps.map((step) => step.type), refusals };
}

export const run = (...actions) => runFrom(initialConnection(), ...actions);

export function reached(store, phase) {
  return new Promise((resolve) => {
    const stop = store.subscribe((state) => {
      if (state.phase !== phase) return;
      queueMicrotask(() => stop());
      resolve(state);
    });
  });
}

export const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

export function makeTimers() {
  const pending = new Map();
  let next = 0;
  return {
    setTimeout: (fn, ms) => {
      pending.set(++next, { fn, ms });
      return next;
    },
    clearTimeout: (id) => pending.delete(id),
    waits: () => [...pending.values()].map((timer) => timer.ms),
  };
}

export function makeEventSourceClass() {
  const streams = [];
  class FakeEventSource {
    constructor(url) {
      this.url = url;
      this.listeners = new Map();
      this.closed = false;
      streams.push(this);
      queueMicrotask(() => {
        if (!this.closed) this.onopen?.({});
      });
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this.listeners.get(type)?.delete(fn);
    }
    dispatch(type, event) {
      for (const fn of this.listeners.get(type) ?? []) fn(event);
    }
    emit(type, data, id = "") {
      if (this.closed) return;
      this.lastEventId = id || this.lastEventId || "";
      this.dispatch(type, { data: JSON.stringify(data), lastEventId: id });
    }
    drop() {
      if (this.closed) return;
      this.onerror?.({ status: null });
    }
    close() {
      this.closed = true;
    }
  }
  return { FakeEventSource, currentStream: () => streams.findLast((s) => !s.closed) ?? streams.at(-1) };
}

const REFUSAL = Symbol("refusal");
const STATUS = Symbol("status");
export const refusal = (status, body) => ({ [REFUSAL]: { status, body } });
export const accepted = (body) => ({ [STATUS]: { status: 202, body } });

export function makeRouteFetch(routes, currentStream, requests) {
  return async (url, init = {}) => {
    const parsed = new URL(url);
    const method = init.method ?? "GET";
    const body = typeof init.body === "string" ? JSON.parse(init.body) : init.body;
    const req = { method, host: parsed.host, path: parsed.pathname, body };
    requests.push(req);
    let answer = routes[`${method} ${parsed.pathname}`];
    if (typeof answer === "function") answer = await answer(body, req, currentStream());
    const refused = answer?.[REFUSAL];
    if (refused) {
      return {
        ok: false,
        status: refused.status,
        headers: { get: () => "application/json" },
        text: async () => JSON.stringify(refused.body),
      };
    }
    const custom = answer?.[STATUS];
    if (custom) {
      return {
        ok: custom.status >= 200 && custom.status < 300,
        status: custom.status,
        headers: { get: () => "application/json" },
        text: async () => JSON.stringify(custom.body),
      };
    }
    return {
      ok: true,
      status: 200,
      headers: { get: () => "application/json" },
      text: async () => JSON.stringify(answer ?? {}),
    };
  };
}
