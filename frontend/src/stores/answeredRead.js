// Marasi can announce a response before it has stored it, so a pair read
// because of that event can still come without one.
const READS = 10;
const WAIT_MS = 100;

/**
 * Reads a pair whose response was announced until its details have the
 * response, or a second has passed. `read()` gives the details or null;
 * `wanted()` says whether anything still waits for them. Bind `read` to the
 * connection that announced it, so no retry goes to another one.
 */
export async function readAnswered(read, wanted) {
  for (let tries = 1; ; tries++) {
    const details = await read();
    if (!details || details.Response?.Raw || tries === READS || !wanted()) return details;
    await new Promise((resolve) => setTimeout(resolve, WAIT_MS));
  }
}
