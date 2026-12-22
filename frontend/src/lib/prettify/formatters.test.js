import test from "node:test";
import assert from "node:assert/strict";
import { FORMATTERS, prettify } from "./formatters.js";

const json = (text) => prettify(text, "json");
const lines = (...all) => all.join("\n");

test("JSON is laid out one member or element per line", () => {
  assert.equal(
    json('{"a":[1,true,null],"b":{"c":"d"},"e":[],"f":{ }}'),
    lines("{", '  "a": [', "    1,", "    true,", "    null", "  ],", '  "b": {', '    "c": "d"', "  },", '  "e": [],', '  "f": {}', "}"),
  );
});

test("JSON values, duplicate keys, escapes and key order come through unchanged", () => {
  assert.equal(
    json('{"z":9007199254740993,"a":1.0,"z":-0,"e":1E+2,"s":"\\u003c<\\/\\" ,{\\\\"}'),
    lines("{", '  "z": 9007199254740993,', '  "a": 1.0,', '  "z": -0,', '  "e": 1E+2,', '  "s": "\\u003c<\\/\\" ,{\\\\"', "}"),
  );
});

test("whitespace that keeps two JSON tokens apart is kept", () => {
  assert.equal(json("1 000"), "1 000");
  assert.equal(json("[1 000, tr\tue]"), lines("[", "  1 000,", "  tr ue", "]"));
  assert.equal(json('["a"\n"b"]'), lines("[", '  "a"', '  "b"', "]"));
});

test("JSON that is already indented gets the app's indentation, and prettifying again changes nothing", () => {
  const pretty = lines("{", '  "a": [', "    1", "  ]", "}");
  assert.equal(json('{\r\n\t"a" :\r\n\t[ 1 ]\r\n}\r\n'), pretty);
  assert.equal(json(pretty), pretty);
});

test("truncated JSON is laid out as far as it goes", () => {
  assert.equal(json('{"a":[1,{"b":"c d'), lines("{", '  "a": [', "    1,", "    {", '      "b": "c d'));
  assert.equal(json('{"a":'), lines("{", '  "a":'));
  assert.equal(json("[1,"), lines("[", "  1,"));
  assert.equal(json("[{"), lines("[", "  {"));
});

test("invalid JSON keeps every character", () => {
  assert.equal(json("[1}"), lines("[", "  1", "}"));
  assert.equal(json("{]"), lines("{", "]"));
  assert.equal(json("[\u0000]"), lines("[", "  \u0000", "]"));
  assert.equal(json("[\u00a01]"), lines("[", "  \u00a01", "]"));
});

test("text around the JSON, such as a guard or a callback, stays as it is", () => {
  assert.equal(json(")]}',\n[1]"), lines(")]}',", "[", "  1", "]"));
  assert.equal(json('cb({"a":1});'), lines("cb({", '  "a": 1', "});"));
});

test("several JSON values start on lines of their own", () => {
  assert.equal(json('{"a":1}\n{"b":2}{"c":3}'), lines("{", '  "a": 1', "}", "{", '  "b": 2', "}", "{", '  "c": 3', "}"));
});

test("very deep JSON stops indenting instead of growing without end", () => {
  const deep = "[".repeat(100_000);
  const pretty = json(deep);
  assert.equal(pretty.replace(/\s/g, ""), deep);
  assert.ok(pretty.length < 30_000_000);
});

const ndjson = (text) => prettify(text, "ndjson");

test("each NDJSON record is laid out and starts on a line of its own", () => {
  assert.equal(ndjson('{"a":1}\r\n\r\n[2]\n3\n'), lines("{", '  "a": 1', "}", "[", "  2", "]", "3"));
});

test("a broken NDJSON record doesn't run into the next one", () => {
  assert.equal(
    ndjson('{"a":1}\n{"b":[1,"x\n{"c":2}'),
    lines("{", '  "a": 1', "}", "{", '  "b": [', "    1,", '    "x', "{", '  "c": 2', "}"),
  );
});

test("NDJSON whose records span lines is laid out as JSON", () => {
  const pretty = lines("{", '  "a": 1', "}", "{", '  "b": 2', "}");
  assert.equal(ndjson(pretty), pretty);
});

const form = (text) => prettify(text, "form");

test("a form body gets one field per line, still percent-encoded", () => {
  assert.equal(form("a=1%262&b=x+y&&c&d="), lines("a=1%262&", "b=x+y&&", "c&", "d="));
  assert.equal(form("a=1&"), "a=1&");
  const pretty = lines("a=1&", "b=2");
  assert.equal(form(pretty), pretty);
});

test("whitespace inside a form's values stays", () => {
  assert.equal(form("a=1  2\r\n3&b= 4 "), "a=1  2\r\n3&\nb= 4 ");
});

const withFormatter = (format, run) => {
  FORMATTERS.faulty = format;
  try {
    run();
  } finally {
    delete FORMATTERS.faulty;
  }
};

test("the raw text is returned when anything but whitespace changed", () => {
  for (const changed of ["ab d", "ab cd e", "ab c", "", "a\u00a0b cd"]) {
    withFormatter(() => changed, () => assert.equal(prettify("ab cd", "faulty"), "ab cd"));
  }
  withFormatter(() => "\ta\nb\r\ncd ", () => assert.equal(prettify("ab cd", "faulty"), "\ta\nb\r\ncd "));
});

test("the raw text is returned when a formatter fails", () => {
  withFormatter(
    () => {
      throw new RangeError("Invalid string length");
    },
    () => assert.equal(prettify("ab", "faulty"), "ab"),
  );
});

test("a body with no formatter comes back as it is", () => {
  assert.equal(prettify("ab", null), "ab");
  assert.equal(prettify("ab", "toString"), "ab");
});
