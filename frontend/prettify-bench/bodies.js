// The bodies the benchmark loads: generated JSON, XML and HTML, and
// minified JavaScript and CSS from pinned npm releases (run.js downloads and
// checks them).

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

/** One-line XML of at least `size` characters: a list of small records with text, attributes and CDATA. */
export function xmlBody(size) {
  const records = [];
  for (let i = 0, length = 0; length < size; i++) {
    const record = `<item id="${i}" state="open"><name>User ${i}</name><email>u${i}@example.com</email><tags><tag>a</tag><tag>b</tag></tags><note><![CDATA[1 < ${i}]]></note><none/></item>`;
    records.push(record);
    length += record.length;
  }
  return `<?xml version="1.0" encoding="UTF-8"?><items xmlns="urn:example">${records.join("")}</items>`;
}

/** A page on one line of at least `size` characters: cards with running text, inline icons and a script in every tenth. */
export function htmlBody(size) {
  const cards = [];
  for (let i = 0, length = 0; length < size; i++) {
    const card = `<div class="card" id="c${i}"><h2>Item ${i}</h2><p>Some <b>bold</b> and <a href="/items/${i}">linked</a> text.</p><ul><li>One<li>Two</ul><button type="button"><svg viewBox="0 0 8 8"><path d="M0 0h8v8z"/></svg> Buy</button></div>`;
    const script = i % 10 ? "" : `<script>window.items=window.items||[];items.push({id:${i},name:"Item ${i}"});if(items.length>9){draw(items)}</script>`;
    cards.push(card + script);
    length += card.length + script.length;
  }
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Items</title><style>.card{margin:1px}.card p{color:red}</style></head><body>${cards.join("")}</body></html>`;
}

const GENERATORS = { json: jsonBody, xml: xmlBody, html: htmlBody };

/** The generated body that an entry of `BODIES` with a `size` stands for. */
export const generatedBody = ({ format, size }) => GENERATORS[format](size);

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

const JSON_TYPE = "application/json";

/** Minified files from npm, pinned by version and the registry's sha512. */
export const PACKAGES = {
  jquery: {
    label: "jQuery 3.7.1",
    format: "js",
    tarball: "https://registry.npmjs.org/jquery/-/jquery-3.7.1.tgz",
    integrity: "sha512-m4avr8yL8kmFN8psrbFFFmB/If14iN5o9nw/NgnnM+kybDJpRsAynV2BsfpTYrTRysYUdADVD7CkUUizgkpLfg==",
    file: "package/dist/jquery.min.js",
  },
  echarts: {
    label: "ECharts 5.6.0",
    format: "js",
    tarball: "https://registry.npmjs.org/echarts/-/echarts-5.6.0.tgz",
    integrity: "sha512-oTbVTsXfKuEhxftHqL5xprgLoc0k7uScAwtryCgWF6hPYFLRwOUHiFmHGCBKP5NPFNkDVopOieyUqYGH8Fa3kA==",
    file: "package/dist/echarts.min.js",
  },
  mermaid: {
    label: "Mermaid 11.4.1",
    format: "js",
    tarball: "https://registry.npmjs.org/mermaid/-/mermaid-11.4.1.tgz",
    integrity: "sha512-Mb01JT/x6CKDWaxigwfZYuYmDZ6xtrNwNlidKZwkSrDaY9n90tdrJTV5Umk+wP1fZscGptmKFXHsXMDEVZ+Q6A==",
    file: "package/dist/mermaid.min.js",
  },
  bootstrap: {
    label: "Bootstrap 5.3.3",
    format: "css",
    tarball: "https://registry.npmjs.org/bootstrap/-/bootstrap-5.3.3.tgz",
    integrity: "sha512-8HLCdWgyoMguSO9o+aH+iuZ+aht+mzW0u3HIMzVu7Srrpv7EBBxTnrFlSCskwdY1+EOFQSm7uMJhNQHkdPcmjg==",
    file: "package/dist/css/bootstrap.min.css",
  },
};

export const BODIES = [
  { id: "json-100kb", label: "JSON 100 KB", format: "json", contentType: JSON_TYPE, size: 100_000 },
  { id: "json-1mb", label: "JSON 1 MB", format: "json", contentType: JSON_TYPE, size: 1_000_000 },
  { id: "json-10mb", label: "JSON 10 MB", format: "json", contentType: JSON_TYPE, size: 10_000_000 },
  { id: "xml-1mb", label: "XML 1 MB", format: "xml", contentType: "application/xml", size: 1_000_000 },
  { id: "xml-10mb", label: "XML 10 MB", format: "xml", contentType: "application/xml", size: 10_000_000 },
  { id: "html-1mb", label: "HTML 1 MB", format: "html", contentType: "text/html", size: 1_000_000 },
  { id: "html-10mb", label: "HTML 10 MB", format: "html", contentType: "text/html", size: 10_000_000 },
  ...Object.entries(PACKAGES).map(([id, { label, format }]) => ({ id, label, format, contentType: `text/${format === "js" ? "javascript" : format}`, file: `${id}.${format}` })),
];
