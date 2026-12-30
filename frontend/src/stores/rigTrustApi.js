// Machine-local rig and Checkpoint script approvals over the service client:
// GET /rigs/trust and DELETE /rigs/trust/{digest}.

/** An approved rig package version, from GET /rigs/trust. */
export function toTrustedPackage(item) {
  return {
    digest: item.digest ?? "",
    packageId: item.package_id ?? "",
    permissions: Array.isArray(item.granted_permissions) ? item.granted_permissions : [],
    approvedAt: item.approved_at ?? "",
  };
}

/** An approved Checkpoint script, from GET /rigs/trust. */
export function toTrustedCheckpointScript(item) {
  return {
    digest: item.digest ?? "",
    approvedAt: item.approved_at ?? "",
  };
}

/** The full trust list from GET /rigs/trust. */
export function toTrustList(body) {
  return {
    packages: (body?.packages ?? []).map(toTrustedPackage),
    checkpointScripts: (body?.checkpoint_scripts ?? []).map(toTrustedCheckpointScript),
  };
}

export function createRigTrustApi(client) {
  return {
    list: async () => toTrustList(await client.get("/rigs/trust")),
    revoke: (digest) => (client.bind?.() ?? client).del(`/rigs/trust/${encodeURIComponent(digest)}`),
  };
}
