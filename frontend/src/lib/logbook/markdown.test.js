import { test } from "node:test";
import assert from "node:assert/strict";
import { artifactMarkdown, renderMarkdown } from "./markdown.js";

test("renders GFM formatting with single line breaks preserved", () => {
  const source = [
    "# Heading",
    "",
    "Line one",
    "Line two with **bold**, *italic*, ~~strike~~, and `inline`.",
    "",
    "- [x] done",
    "- [ ] todo",
    "",
    "| Col A | Col B |",
    "| :--- | ---: |",
    "| 1 | 2 |",
    "",
    "> quoted",
    "",
    "```js",
    "const x = 1 < 2;",
    "```",
  ].join("\n");

  const { html, imageArtifactIds } = renderMarkdown(source);
  assert.deepEqual(imageArtifactIds, []);
  assert.match(html, /<h1>Heading<\/h1>/);
  assert.match(html, /Line one<br>Line two with <strong>bold<\/strong>, <em>italic<\/em>, <del>strike<\/del>, and <code>inline<\/code>\./);
  assert.match(html, /<input type="checkbox" disabled checked[^>]*>/);
  assert.match(html, /<input type="checkbox" disabled[^>]*>/);
  assert.match(html, /<table>[\s\S]*<th align="left">Col A<\/th>[\s\S]*<th align="right">Col B<\/th>[\s\S]*<td align="left">1<\/td>[\s\S]*<td align="right">2<\/td>/);
  assert.match(html, /<blockquote>[\s\S]*<p>quoted<\/p>[\s\S]*<\/blockquote>/);
  assert.match(html, /<pre><code class="language-js">const x = 1 &lt; 2;\n<\/code><\/pre>/);
  assert.deepEqual(renderMarkdown(""), { html: "", imageArtifactIds: [] });
});

test("escapes all raw HTML tokens to visible literal text without executing or stripping them", () => {
  const payloads = [
    "<script>alert(1)</script>",
    "Payload: <img src=x onerror=alert(1)> works",
    "<script>\nalert(1)\n</script>",
    "<div><svg onload=alert(1)></svg></div>",
    '<a href="javascript:alert(1)">raw link</a>',
    "<!-- <script>x</script> -->",
    "> <iframe src=\"https://evil.example\"></iframe>",
    "| <img onerror=alert(1)> |\n| --- |\n| <b>bold</b> |",
  ];

  for (const input of payloads) {
    const { html } = renderMarkdown(input);
    assert.doesNotMatch(html, /<(script|img|iframe|svg|div|b)\b/i, `raw tag leaked for ${input}: ${html}`);
    assert.doesNotMatch(html, /<a\b/i, `raw anchor leaked for ${input}: ${html}`);
    assert.doesNotMatch(html, /<!--/, `raw comment leaked for ${input}: ${html}`);
  }

  assert.match(renderMarkdown("<script>alert(1)</script>").html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(
    renderMarkdown("Payload: <img src=x onerror=alert(1)> works").html,
    /Payload: &lt;img src=x onerror=alert\(1\)&gt; works/,
  );
  assert.match(
    renderMarkdown("<script>\nalert(1)\n</script>").html,
    /<p>&lt;script&gt;<br>alert\(1\)<br>&lt;\/script&gt;<\/p>/,
  );
});

test("allows only http(s) external links and neutralizes dangerous or disallowed URL schemes", () => {
  const ok = renderMarkdown('[Advisory](https://example.com/vuln?a=1&b=2 "CVE <1>") and http://localhost:8080/test').html;
  assert.match(
    ok,
    /<a href="https:\/\/example\.com\/vuln\?a=1&amp;b=2" data-external-link="https:\/\/example\.com\/vuln\?a=1&amp;b=2" rel="noopener noreferrer" title="CVE &lt;1&gt;">Advisory<\/a>/,
  );
  assert.match(
    ok,
    /<a href="http:\/\/localhost:8080\/test" data-external-link="http:\/\/localhost:8080\/test" rel="noopener noreferrer">http:\/\/localhost:8080\/test<\/a>/,
  );

  const blocked = [
    "[js](javascript:alert(1))",
    "[JS](JavaScript:alert(1))",
    "[ent](java&#x73;cript:alert(1))",
    "[data](data:text/html,<script>alert(1)</script>)",
    "[vbs](vbscript:msgbox(1))",
    "[file](file:///etc/passwd)",
    "[rel](/admin)",
    "[proto](//evil.example/x)",
    "user@example.com",
  ];
  for (const input of blocked) {
    const { html } = renderMarkdown(input);
    assert.doesNotMatch(html, /<a\b/i, `disallowed link rendered anchor for ${input}: ${html}`);
    assert.doesNotMatch(html, /href=/i, `disallowed link emitted href for ${input}: ${html}`);
  }
  assert.match(renderMarkdown("[click me](javascript:alert(1))").html, /click me/);
});

test("never renders img tags for remote or unsafe image URLs", () => {
  const remote = renderMarkdown('![Tracking pixel](https://evil.example/track.png "Tracker")');
  assert.deepEqual(remote.imageArtifactIds, []);
  assert.doesNotMatch(remote.html, /<img\b/i);
  assert.match(
    remote.html,
    /<a href="https:\/\/evil\.example\/track\.png" class="md-remote-image" data-external-link="https:\/\/evil\.example\/track\.png" data-remote-image="true" rel="noopener noreferrer" title="Tracker">\[Image: Tracking pixel\]<\/a>/,
  );

  const unsafeImages = [
    "![inline](data:image/png;base64,iVBORw0KGgo=)",
    "![xss](javascript:alert(1))",
    "![rel](/images/secret.png)",
    "![proto](//evil.example/x.png)",
  ];
  for (const input of unsafeImages) {
    const { html, imageArtifactIds } = renderMarkdown(input);
    assert.deepEqual(imageArtifactIds, []);
    assert.doesNotMatch(html, /<img\b/i, `img tag leaked for ${input}: ${html}`);
    assert.doesNotMatch(html, /<a\b/i, `anchor leaked for ${input}: ${html}`);
    assert.doesNotMatch(html, /href=/i, `href leaked for ${input}: ${html}`);
  }
  assert.match(renderMarkdown("![my alt](data:image/png;base64,AA==)").html, /\[Image: my alt\]/);
});

const IMG_ARTIFACT = { ID: "art-img-1", Filename: "login.png", MimeType: "image/png", Size: 2048 };

test("renders record-scoped image artifact references inline with blob URLs only", () => {
  const pending = renderMarkdown("![Login screen](artifact:art-img-1)\n![Again](artifact:art-img-1)", {
    artifacts: [IMG_ARTIFACT],
  });
  assert.deepEqual(pending.imageArtifactIds, ["art-img-1"]);
  assert.match(pending.html, /data-artifact-image="art-img-1"/);
  assert.doesNotMatch(pending.html, /<img\b/i);

  const loaded = renderMarkdown("![Login screen](artifact:art-img-1)", {
    artifacts: [IMG_ARTIFACT],
    artifactUrls: { "art-img-1": "blob:https://wails.localhost/abc-123" },
  });
  assert.deepEqual(loaded.imageArtifactIds, ["art-img-1"]);
  assert.match(
    loaded.html,
    /<button type="button" class="md-artifact-image-btn" data-artifact-inspect="art-img-1"[^>]*><img src="blob:https:\/\/wails\.localhost\/abc-123" alt="Login screen"[^>]*><\/button>/,
  );

  // Defense-in-depth: never emit a non-blob URL even if passed in artifactUrls.
  const tampered = renderMarkdown("![Login screen](artifact:art-img-1)", {
    artifacts: [IMG_ARTIFACT],
    artifactUrls: { "art-img-1": "https://evil.example/leak.png" },
  });
  assert.doesNotMatch(tampered.html, /<img\b/i);

  const failed = renderMarkdown("![Login screen](artifact:art-img-1)", {
    artifacts: [IMG_ARTIFACT],
    artifactUrls: { "art-img-1": null },
  });
  assert.doesNotMatch(failed.html, /<img\b/i);
  assert.match(failed.html, /Could not load Login screen/);

  // Image inside an external link never nests a <button> inside <a>.
  const nested = renderMarkdown("[![Login screen](artifact:art-img-1)](https://example.com)", {
    artifacts: [IMG_ARTIFACT],
    artifactUrls: { "art-img-1": "blob:https://wails.localhost/abc-123" },
  });
  assert.match(nested.html, /<a href="https:\/\/example\.com\/"[^>]*><span class="md-artifact-image-wrap"[^>]*><img src="blob:https:\/\/wails\.localhost\/abc-123"/);
  assert.doesNotMatch(nested.html, /<button\b/i);
});

const LOG_ARTIFACT = { ID: "art-log-1", Filename: "trace.har", MimeType: "application/json", Size: 4096 };
const BIN_ARTIFACT = { ID: "art-bin-1", Filename: "dump.zip", MimeType: "application/zip", Size: 8192 };

test("renders non-image artifact links as clickable chips and missing/foreign IDs as Missing artifact placeholders", () => {
  const nonImage = renderMarkdown(
    "[Capture](artifact:art-log-1) and ![Dump](artifact:art-bin-1) and [Shot link](artifact:art-img-1)",
    { artifacts: [IMG_ARTIFACT, LOG_ARTIFACT, BIN_ARTIFACT] },
  );
  assert.deepEqual(nonImage.imageArtifactIds, []);
  assert.doesNotMatch(nonImage.html, /<img\b/i);
  assert.match(
    nonImage.html,
    /<button type="button" class="md-artifact-link" data-artifact-link="art-log-1" data-artifact-kind="text"[^>]*>Capture<\/button>/,
  );
  assert.match(
    nonImage.html,
    /<button type="button" class="md-artifact-link" data-artifact-link="art-bin-1" data-artifact-kind="file"[^>]*>Dump<\/button>/,
  );
  assert.match(
    nonImage.html,
    /<button type="button" class="md-artifact-link" data-artifact-link="art-img-1" data-artifact-kind="image"[^>]*>Shot link<\/button>/,
  );

  // Missing or foreign-record artifact IDs must never leak or trigger loads.
  const missing = renderMarkdown(
    "![Deleted shot](artifact:foreign-1) and [Old log](artifact:foreign-2)",
    { artifacts: [IMG_ARTIFACT] },
  );
  assert.deepEqual(missing.imageArtifactIds, []);
  assert.doesNotMatch(missing.html, /<img\b/i);
  assert.doesNotMatch(missing.html, /data-artifact-link=/);
  assert.doesNotMatch(missing.html, /data-artifact-inspect=/);
  assert.match(missing.html, /data-artifact-missing="foreign-1"[^>]*>Missing artifact: Deleted shot<\/span>/);
  assert.match(missing.html, /data-artifact-missing="foreign-2"[^>]*>Missing artifact: Old log<\/span>/);
});

test("artifactMarkdown formats image and non-image references and escapes brackets", () => {
  assert.equal(artifactMarkdown(IMG_ARTIFACT), "![login.png](artifact:art-img-1)");
  assert.equal(artifactMarkdown(LOG_ARTIFACT), "[trace.har](artifact:art-log-1)");
  assert.equal(
    artifactMarkdown({ ID: "a-3", Filename: "shot [1]\nfinal.png", MimeType: "image/png" }),
    "![shot \\[1\\] final.png](artifact:a-3)",
  );
  assert.equal(artifactMarkdown({ ID: "a-4", Filename: "", MimeType: "application/pdf" }), "[artifact](artifact:a-4)");
});
