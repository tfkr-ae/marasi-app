// What was wrong with the TLS of the origin that carried a pair. Marasi
// accepts any certificate and TLS 1.0 and 1.1, and records both in the pair's
// metadata once it has its response: `origin_certificate_error`, every reason
// from Go's crypto/x509 joined with "; ", and `origin_outdated_tls`, the version.

export const CERTIFICATE_TERM = "metadata.origin_certificate_error:*";
export const OUTDATED_TLS_TERM = "metadata.origin_outdated_tls:*";

// Go words the trust and the host by platform and certificate.
const REASONS = [
  [/current time \S+ is after /, "expired"],
  [/current time \S+ is before /, "not valid yet"],
  [/certificate is valid for |not valid for any names|cannot validate certificate for |certificate relies on legacy Common Name/, "for another host"],
  [/unknown authority|not trusted/, "not trusted"],
];

/** The warnings for a pair's `metadata`: { id, short, label, detail }, `short` for a tight place and `detail` as Marasi wrote it. */
export function tlsWarnings(metadata) {
  const error = metadata?.origin_certificate_error;
  const version = metadata?.origin_outdated_tls;
  const reasons = REASONS.filter(([pattern]) => pattern.test(error)).map(([, reason]) => reason);
  return [
    ...(error ? [{ id: "certificate", short: "Bad certificate", label: reasons.length ? `Certificate ${reasons.join(", ")}` : "Certificate not valid", detail: String(error) }] : []),
    ...(version ? [{ id: "outdated-tls", short: String(version), label: `Outdated ${version}`, detail: `The origin speaks nothing newer than ${version}` }] : []),
  ];
}
