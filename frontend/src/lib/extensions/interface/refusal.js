// What an interface is told of a call that failed: a code and a message, and
// nothing of the control API behind it, such as its address or its routes.
import { isSuperseded, ServiceError } from "../../service/errors.js";

class Refusal extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

/** The error for a call a part refuses. */
export const refuse = (code, message) => new Refusal(code, message);

/** `err` as `{code, message}`, for the interface. */
export function toAnswer(err) {
  if (err instanceof Refusal) return { code: err.code, message: err.message };
  if (isSuperseded(err)) return { code: "connection_lost", message: "The connection was lost" };
  if (err instanceof ServiceError) {
    const code = err.code ?? "failed";
    return { code, message: err.body?.message || code.replaceAll("_", " ") };
  }
  console.error("Answering an interface failed:", err);
  return { code: "failed", message: "The app couldn't answer" };
}
