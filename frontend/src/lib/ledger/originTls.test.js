import { test } from "node:test";
import assert from "node:assert/strict";
import { tlsWarnings } from "./originTls.js";

const labels = (metadata) => tlsWarnings(metadata).map(({ label }) => label);
const EXPIRED = "x509: certificate has expired or is not yet valid: current time 2026-12-23T10:00:00+04:00 is after 2015-04-12T23:59:59Z";
const EARLY = "x509: certificate has expired or is not yet valid: current time 2026-12-23T10:00:00+04:00 is before 2030-01-01T00:00:00Z";

test("a pair with nothing recorded has no warning", () => {
  for (const metadata of [undefined, null, {}, { intercepted: true }]) assert.deepEqual(tlsWarnings(metadata), []);
});

test("a certificate's reasons are named in short, and kept whole", () => {
  for (const [error, label] of [
    [EXPIRED, "Certificate expired"],
    [EARLY, "Certificate not valid yet"],
    ["x509: certificate signed by unknown authority", "Certificate not trusted"],
    ["x509: “self-signed.test” certificate is not trusted", "Certificate not trusted"],
    ["x509: certificate is valid for a.test, not b.test", "Certificate for another host"],
    ["x509: cannot validate certificate for 10.0.0.1 because it doesn't contain any IP SANs", "Certificate for another host"],
    [`${EXPIRED}; x509: certificate is valid for a.test, not b.test; x509: certificate signed by unknown authority`, "Certificate expired, for another host, not trusted"],
    ["the origin sent no certificate", "Certificate not valid"],
  ]) {
    const [warning] = tlsWarnings({ origin_certificate_error: error });
    assert.equal(warning.label, label);
    assert.equal(warning.detail, error);
  }
});

test("outdated TLS is named by its version, after the certificate", () => {
  assert.deepEqual(labels({ origin_outdated_tls: "TLS 1.0" }), ["Outdated TLS 1.0"]);
  assert.deepEqual(labels({ origin_outdated_tls: "TLS 1.1", origin_certificate_error: EXPIRED }), ["Certificate expired", "Outdated TLS 1.1"]);
});
