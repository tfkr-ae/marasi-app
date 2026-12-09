import { test } from "node:test";
import assert from "node:assert/strict";
import { readablePattern, readableRule } from "./scopeRules.js";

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
