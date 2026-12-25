// The jobs store's api over the service client, in the shape createJobsStore
// reads: GET /jobs's {name, complete, done, total} as {Name, Complete, Done,
// Total}.

/** A job from GET /jobs, in the store's fields. */
export function toJob(job) {
  return {
    Name: job.name,
    Complete: job.complete,
    Done: job.done ?? 0,
    Total: job.total ?? 0,
  };
}

/** The running job a job.progress event names, in the store's fields. */
export const progressJob = (progress) => toJob({ ...progress, complete: false });

export function createJobsApi(client) {
  return {
    /** The client bound to its connection now, for a multi-step action (boundAction.js). */
    bind: () => client.bind?.(),
    async listJobs() {
      const answer = await client.get("/jobs");
      return (answer?.items ?? []).map(toJob);
    },
    rebuildJob: (name) => client.post(`/jobs/${encodeURIComponent(name)}/rebuild`),
  };
}
