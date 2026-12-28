// A fake service client for the store suites (not used by the app): routes
// map "METHOD /path" to a body, or to a function of (query, body) returning
// one. A missing route, or an answer { status >= 400, body }, refuses as the
// service would, with the ServiceError the real client throws. Calls are
// recorded as { method, path, query, body }, with `headers` when the call adds
// any (a route function gets them third, and a call's `raw` bytes as its body). bind() ties a link to the
// current generation until leave() bumps it, rejecting superseded before
// and after each call just as createServiceClient does.
import { serviceError, superseded } from "../lib/service/errors.js";

export function fakeServiceClient(routes) {
  const calls = [];
  let generation = 0;
  async function request(method, path, { query, body, raw, headers } = {}) {
    calls.push({ method, path, query, body, ...(headers ? { headers } : {}) });
    let answer = routes[`${method} ${path}`];
    if (answer === undefined) answer = { status: 404, body: { error: "not_found" } };
    if (typeof answer === "function") answer = await answer(query ?? {}, body ?? raw, headers ?? {});
    if (answer && typeof answer.status === "number" && answer.status >= 400) {
      throw serviceError({ method, path, status: answer.status, body: answer.body });
    }
    return answer;
  }
  return {
    calls,
    request,
    get: (path, query, options) => request("GET", path, { ...options, query }),
    post: (path, body, query, options) => request("POST", path, { ...options, body, query }),
    put: (path, body, query, options) => request("PUT", path, { ...options, body, query }),
    del: (path, body, query, options) => request("DELETE", path, { ...options, body, query }),
    leave: () => generation++,
    on: () => () => {},
    bind() {
      const mine = generation;
      const live = () => mine === generation;
      const self = this;
      const wrap = (key, method) => async (path, ...args) => {
        if (!live()) throw superseded(`${method} ${path}`);
        const result = await self[key](path, ...args);
        if (!live()) throw superseded(`${method} ${path}`);
        return result;
      };
      return {
        live,
        request: async (method, path, options) => {
          if (!live()) throw superseded(`${method} ${path}`);
          const result = await self.request(method, path, options);
          if (!live()) throw superseded(`${method} ${path}`);
          return result;
        },
        get: wrap("get", "GET"),
        post: wrap("post", "POST"),
        put: wrap("put", "PUT"),
        del: wrap("del", "DELETE"),
      };
    },
  };
}
