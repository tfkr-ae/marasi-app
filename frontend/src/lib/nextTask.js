/**
 * Resolves in a new task, so input and drawing get their turn first.
 * setTimeout would add 4 ms once nested.
 */
export const nextTask = () =>
  new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      resolve();
    };
    port2.postMessage(0);
  });
