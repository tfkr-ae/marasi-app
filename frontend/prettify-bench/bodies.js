// The bodies the benchmark loads: generated JSON, and minified JavaScript
// from pinned npm releases (run.js downloads and checks them).

/** One-line JSON of at least `size` characters: an array of small records, as an API lists them. */
export function jsonBody(size) {
  const records = [];
  let length = 2;
  for (let i = 0; length < size; i++) {
    const record = JSON.stringify({
      id: i,
      name: `User ${i}`,
      email: `u${i}@example.com`,
      tags: ["a", "b"],
      nested: { x: i / 3, ok: i % 2 === 0, none: null },
    });
    records.push(record);
    length += record.length + 1;
  }
  return `[${records.join(",")}]`;
}

/** `body` as the raw HTTP response the drawer shows. */
export function httpResponse(body, contentType) {
  const head = [
    "HTTP/1.1 200 OK",
    "Date: Tue, 22 Dec 2026 08:00:00 GMT",
    `Content-Type: ${contentType}`,
    "Cache-Control: no-store",
    "X-Request-Id: 7f3c1e0a",
    `Content-Length: ${body.length}`,
  ];
  return `${head.join("\r\n")}\r\n\r\n${body}`;
}

const JS = "text/javascript";
const JSON_TYPE = "application/json";

/** Minified files from npm, pinned by version and the registry's sha512. */
export const PACKAGES = {
  jquery: {
    label: "jQuery 3.7.1",
    tarball: "https://registry.npmjs.org/jquery/-/jquery-3.7.1.tgz",
    integrity: "sha512-m4avr8yL8kmFN8psrbFFFmB/If14iN5o9nw/NgnnM+kybDJpRsAynV2BsfpTYrTRysYUdADVD7CkUUizgkpLfg==",
    file: "package/dist/jquery.min.js",
  },
  echarts: {
    label: "ECharts 5.6.0",
    tarball: "https://registry.npmjs.org/echarts/-/echarts-5.6.0.tgz",
    integrity: "sha512-oTbVTsXfKuEhxftHqL5xprgLoc0k7uScAwtryCgWF6hPYFLRwOUHiFmHGCBKP5NPFNkDVopOieyUqYGH8Fa3kA==",
    file: "package/dist/echarts.min.js",
  },
  mermaid: {
    label: "Mermaid 11.4.1",
    tarball: "https://registry.npmjs.org/mermaid/-/mermaid-11.4.1.tgz",
    integrity: "sha512-Mb01JT/x6CKDWaxigwfZYuYmDZ6xtrNwNlidKZwkSrDaY9n90tdrJTV5Umk+wP1fZscGptmKFXHsXMDEVZ+Q6A==",
    file: "package/dist/mermaid.min.js",
  },
};

export const BODIES = [
  { id: "json-100kb", label: "JSON 100 KB", format: "json", contentType: JSON_TYPE, size: 100_000 },
  { id: "json-1mb", label: "JSON 1 MB", format: "json", contentType: JSON_TYPE, size: 1_000_000 },
  { id: "json-10mb", label: "JSON 10 MB", format: "json", contentType: JSON_TYPE, size: 10_000_000 },
  ...Object.entries(PACKAGES).map(([id, { label }]) => ({ id, label, format: "javascript", contentType: JS, file: `${id}.js` })),
];
