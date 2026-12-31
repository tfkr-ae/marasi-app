// Gathers events that come fast, such as a live stream's messages, and
// hands them to `apply` together, in order, once `schedule` runs its
// callback: one store update for many events instead of one each.

/** The default schedule: about every 100 ms. */
export const every100ms = (run) => setTimeout(run, 100);

/**
 * A schedule for a batch that shows at once when it comes alone: a microtask
 * after 200 ms of quiet, then 16 ms doubling to 100 while batches keep
 * coming, so a burst costs a few updates.
 */
export function burstSchedule() {
  let ranAt = -Infinity;
  let delay = 0;
  return (run) => {
    delay = Date.now() - ranAt > 200 ? 0 : Math.min(100, delay * 2 || 16);
    const fire = () => {
      ranAt = Date.now();
      run();
    };
    if (delay === 0) queueMicrotask(fire);
    else setTimeout(fire, delay);
  };
}

/** Returns push(event): queues the event for the next batch. `push.clear()` drops queued events. */
export function eventBatch(apply, schedule = every100ms) {
  let queued = [];
  let scheduled = false;
  let generation = 0;
  const push = (event) => {
    queued.push(event);
    if (scheduled) return;
    scheduled = true;
    const gen = generation;
    schedule(() => {
      if (gen !== generation) return;
      const events = queued;
      queued = [];
      scheduled = false;
      if (events.length > 0) apply(events);
    });
  };
  push.clear = () => {
    generation++;
    queued = [];
    scheduled = false;
  };
  return push;
}
