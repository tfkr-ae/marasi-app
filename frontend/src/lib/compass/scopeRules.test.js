import { test } from "node:test";
import assert from "node:assert/strict";
import { errorRange, includesIdle, initialRuleDraft, isIPHost, parentDomainOf, policyLabel, quoteMeta, readablePattern, readableRule, urlPresets, withScheme } from "./scopeRules.js";

const rule = (parts) => ({ scheme: "", host: "", port: "", path: "", ...parts });

test("a pattern reads without its escapes", () => {
  assert.equal(readablePattern("cdn\\.acme\\.net"), "cdn.acme.net");
  assert.equal(readablePattern("/login\\.php"), "/login.php");
});

test("a host with any subdomain reads *.host, in either shape the service and the presets write", () => {
  assert.equal(readablePattern("(.*\\.)?acme\\.test"), "*.acme.test");
  assert.equal(readablePattern(".*\\.gstatic\\.com"), "*.gstatic.com");
});

test("a path and everything below it reads /**", () => {
  assert.equal(readablePattern("/static(/.*)?"), "/static/**");
  assert.equal(readablePattern("(/.*)?"), "/**");
});

test("any run of characters reads *", () => {
  assert.equal(readablePattern("/static/.*"), "/static/*");
  assert.equal(readablePattern(".*"), "*");
  assert.equal(readablePattern("/api/.*/users"), "/api/*/users");
});

test("an empty pattern reads as nothing", () => {
  assert.equal(readablePattern(""), "");
  assert.equal(readablePattern(undefined), "");
});

test("a rule reads as one URL-shaped pattern, leaving out the parts it leaves empty", () => {
  assert.deepEqual(readableRule(rule({ host: "cdn\\.acme\\.net" })), {
    scheme: "",
    host: "cdn.acme.net",
    port: "",
    path: "",
    text: "cdn.acme.net",
    raw: "Host cdn\\.acme\\.net",
  });
  assert.deepEqual(readableRule(rule({ scheme: "https", host: "(.*\\.)?acme\\.test", port: "8443", path: "/static(/.*)?" })), {
    scheme: "https://",
    host: "*.acme.test",
    port: ":8443",
    path: "/static/**",
    text: "https://*.acme.test:8443/static/**",
    raw: "Scheme https\nHost (.*\\.)?acme\\.test\nPort 8443\nPath /static(/.*)?",
  });
});

test("a rule with no host reads * for it, so a path-only rule still reads as a URL", () => {
  assert.equal(readableRule(rule({ path: "/logout" })).text, "*/logout");
  assert.equal(readableRule(rule({ port: "8080" })).text, "*:8080");
  assert.equal(readableRule(rule({ scheme: "http" })).text, "http://*");
  assert.equal(readableRule(rule({})).text, "*");
});

test("a path that starts with any characters stands for the host too, so it reads one *", () => {
  assert.equal(readableRule(rule({ path: ".*/complete/search.*" })).text, "*/complete/search*");
  assert.equal(readableRule(rule({ path: ".*GetAsyncData.*" })).text, "*GetAsyncData*");
});

test("the raw rule names each part it sets, as the service matches it", () => {
  assert.equal(
    readableRule(rule({ scheme: "https", host: "(.*\\.)?acme\\.test", path: "/static(/.*)?" })).raw,
    "Scheme https\nHost (.*\\.)?acme\\.test\nPath /static(/.*)?",
  );
  assert.equal(readableRule(rule({ port: "8443" })).raw, "Port 8443");
  assert.equal(readableRule(rule({})).raw, "Any URL");
});

test("a pattern error underlines the fragment Go names, its byte offset read as characters", () => {
  assert.deepEqual(errorRange("api(\\.test", { position: 3, message: "error parsing regexp: missing closing ): `(\\.test`" }), { from: 3, to: 10 });
  // "é" is two bytes in UTF-8, so the byte offset 5 is the character 4.
  assert.deepEqual(errorRange("café[x", { position: 5, message: "error parsing regexp: missing closing ]: `[x`" }), { from: 4, to: 6 });
});

test("a fragment the message doesn't quote runs to the end; no position underlines nothing", () => {
  assert.deepEqual(errorRange("a**b", { position: 1, message: "invalid nested repetition operator" }), { from: 1, to: 4 });
  assert.equal(errorRange("a(", { position: -1, message: "something" }), null);
  assert.equal(errorRange("", { position: 0, message: "x" }), null);
});

const presets = (url) => Object.fromEntries(urlPresets(url).map((p) => [p.key, p.rule]));

test("a URL gives the four presets, each with its literals escaped the way the service writes rules", () => {
  assert.deepEqual(
    urlPresets("https://api.acme.test/v1/orders?id=7").map((p) => [p.key, p.label]),
    [
      ["host", "This host"],
      ["domain", "This domain and its subdomains"],
      ["path", "This path and below"],
      ["exact", "Only this exact URL"],
    ],
  );
  assert.deepEqual(presets("https://api.acme.test/v1/orders?id=7"), {
    host: { host: "api\\.acme\\.test" },
    domain: { host: "(.*\\.)?acme\\.test" },
    path: { host: "api\\.acme\\.test", path: "/v1(/.*)?" },
    exact: { scheme: "https", host: "api\\.acme\\.test", path: "/v1/orders" },
  });
});

test("every regex metacharacter Go's QuoteMeta escapes is escaped in a preset", () => {
  assert.deepEqual(presets("http://a.test/x+y(1)/$[z]{2}^|*.php").exact, {
    scheme: "http",
    host: "a\\.test",
    path: "/x\\+y\\(1\\)/\\$\\[z\\]\\{2\\}\\^\\|\\*\\.php",
  });
});

test("a two-label host is its own parent domain", () => {
  assert.equal(presets("acme.test").domain.host, "(.*\\.)?acme\\.test");
});

test("a URL at the root, or one level down, gives no path preset", () => {
  assert.deepEqual(Object.keys(presets("https://acme.test/")), ["host", "domain", "exact"]);
  assert.deepEqual(Object.keys(presets("https://acme.test/login")), ["host", "domain", "exact"]);
  assert.equal(presets("https://acme.test/static/").path.path, "/static(/.*)?");
});

test("a host reads as the service reads it: lowercased, a non-ASCII name as typed, not in punycode", () => {
  assert.equal(presets("https://user:pw@WWW.Acmé.test:8443/a").host.host, "www\\.acmé\\.test");
  assert.equal(presets("https://www.acmé.test/app/v2/main.js").path.path, "/app/v2(/.*)?");
});

test("an IP address gives no domain preset", () => {
  assert.deepEqual(Object.keys(presets("http://10.0.0.5:8080/a/b")), ["host", "path", "exact"]);
  assert.equal(presets("http://[::1]/").host.host, "::1");
});

test("a URL without a scheme is read as https; one that names a scheme but doesn't parse gives no presets", () => {
  assert.equal(presets("acme.test/a").exact.scheme, "https");
  assert.deepEqual(urlPresets("https://[::1"), []);
  assert.deepEqual(urlPresets("   "), []);
});

test("a host and port without a scheme is read as https, not as a scheme named after the host", () => {
  assert.equal(withScheme("localhost:3000/api"), "https://localhost:3000/api");
  assert.equal(withScheme("  acme.test:8443/login "), "https://acme.test:8443/login");
  assert.equal(withScheme("http://acme.test/"), "http://acme.test/");
  assert.equal(withScheme("https://[::1"), "https://[::1");
  assert.equal(withScheme("   "), "");
  const local = presets("localhost:3000/api");
  assert.equal(local.host.host, "localhost");
  assert.deepEqual(local.exact, { scheme: "https", host: "localhost", port: "3000", path: "/api" });
});

test("only this exact URL keeps a port the URL names, and sets none when it names none", () => {
  assert.equal(presets("https://acme.test:8443/login").exact.port, "8443");
  assert.equal(presets("https://acme.test/login").exact.port, undefined);
});

test("the default policy reads In scope for in and Out of scope for out", () => {
  assert.equal(policyLabel("in"), "In scope");
  assert.equal(policyLabel("out"), "Out of scope");
});

test("the Include rules are idle only while the switch is on, unmatched requests are in scope and an include is on", () => {
  const include = { action: "include", enabled: true };
  assert.equal(includesIdle({ enabled: true, defaultPolicy: "in", rules: [include] }), true);
  assert.equal(includesIdle({ enabled: true, defaultPolicy: "out", rules: [include] }), false);
  assert.equal(includesIdle({ enabled: false, defaultPolicy: "in", rules: [include] }), false);
  assert.equal(includesIdle({ enabled: true, defaultPolicy: "in", rules: [{ ...include, enabled: false }] }), false);
  assert.equal(includesIdle({ enabled: true, defaultPolicy: "in", rules: [{ action: "exclude", enabled: true }] }), false);
  assert.equal(includesIdle({ enabled: true, defaultPolicy: "in" }), false);
});

test("initialRuleDraft preserves an explicit draft alongside From URL without auto-selecting a preset", () => {
  // Explicit draft (e.g. Sitemap placeholder-translated RE2 rule) wins over urlPresets
  assert.deepEqual(
    initialRuleDraft({
      rule: null,
      url: "https://api.acme.test:8443/v2/users/1",
      draft: {
        action: "include",
        scheme: "",
        host: "api\\.acme\\.test",
        port: "8443",
        path: "/v2/users/[0-9]+(/.*)?",
        note: "",
      },
    }),
    {
      draft: {
        action: "include",
        scheme: "",
        host: "api\\.acme\\.test",
        port: "8443",
        path: "/v2/users/[0-9]+(/.*)?",
        note: "",
      },
      preset: null,
    },
  );

  // Without draft, From URL still selects the narrowest directory preset (existing behavior)
  assert.deepEqual(
    initialRuleDraft({ rule: null, url: "https://api.acme.test/v1/orders" }),
    {
      draft: {
        action: "include",
        scheme: "",
        host: "api\\.acme\\.test",
        port: "",
        path: "/v1(/.*)?",
        note: "",
      },
      preset: "path",
    },
  );

  // Origin URL without draft selects host preset
  assert.deepEqual(
    initialRuleDraft({ rule: null, url: "https://api.acme.test" }),
    {
      draft: {
        action: "include",
        scheme: "",
        host: "api\\.acme\\.test",
        port: "",
        path: "",
        note: "",
      },
      preset: "host",
    },
  );

  // Editing an existing rule loads its fields and ignores draft/url presets
  const existing = { action: "exclude", scheme: "https", host: "old\\.test", port: "", path: "/logout", note: "skip" };
  assert.deepEqual(
    initialRuleDraft({ rule: existing, url: "https://other.test/a/b", draft: { host: "ignored" } }),
    {
      draft: { action: "exclude", scheme: "https", host: "old\\.test", port: "", path: "/logout", note: "skip" },
      preset: null,
    },
  );

  // Empty meta gives blank include draft
  assert.deepEqual(initialRuleDraft({}), {
    draft: { action: "include", scheme: "", host: "", port: "", path: "", note: "" },
    preset: null,
  });
});

test("quoteMeta, isIPHost, and parentDomainOf handle literals, IPv4/IPv6, domains, and single-label hosts", () => {
  assert.equal(quoteMeta("api.acme.test/a+b(1)"), "api\\.acme\\.test/a\\+b\\(1\\)");
  assert.equal(quoteMeta(null), "");

  assert.equal(isIPHost("127.0.0.1"), true);
  assert.equal(isIPHost("::1"), true);
  assert.equal(isIPHost("api.acme.test"), false);
  assert.equal(isIPHost("localhost"), false);

  assert.equal(parentDomainOf("api.acme.test"), "acme.test");
  assert.equal(parentDomainOf("a.b.acme.test"), "b.acme.test");
  assert.equal(parentDomainOf("acme.test"), "acme.test");
  assert.equal(parentDomainOf("localhost"), null);
  assert.equal(parentDomainOf("127.0.0.1"), null);
  assert.equal(parentDomainOf("::1"), null);
  assert.equal(parentDomainOf(""), null);
});
