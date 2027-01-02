import test from "node:test";
import assert from "node:assert/strict";
import { compact, FORMATTERS, prettify, prettifyToSend } from "./formatters.js";
import { cpuMs } from "../testTime.js";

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

test("strings in single quotes and backticks are one piece, as double-quoted ones are", () => {
  assert.equal(json(`{"q":'x  y, z','k  1':[\`a: {b}\n  c\`,'it\\'s  "ok", "']}`), lines("{", `  "q": 'x  y, z',`, "  'k  1': [", "    `a: {b}", "  c`,", `    'it\\'s  "ok", "'`, "  ]", "}"));
});

test("comments are one piece, and a line comment keeps its line break", () => {
  assert.equal(json('{"a":1, // a, b  c\n"b":2}'), lines("{", '  "a": 1, // a, b  c', '  "b": 2', "}"));
  assert.equal(json('[1 # one,  two\n,2//x: [\r\n]'), lines("[", "  1 # one,  two", "  ,", "  2//x: [", "]"));
  assert.equal(json('{/* x,  y */"a":/* {  */1}'), lines("{/* x,  y */\"a\":/* {  */1", "}"));
  assert.equal(json('// a,  b\n{"a":1}\n# c,  d'), lines("// a,  b", "{", '  "a": 1', "}", "# c,  d"));
});

test("an apostrophe, backtick or slash that starts no string or comment is only a character", () => {
  assert.equal(json(`{"a":it's,"b":'x,"c":[1,2]}`), lines("{", `  "a": it's,`, `  "b": 'x,`, '  "c": [', "    1,", "    2", "  ]", "}"));
  assert.equal(json(`{"a":'x,"b":"it's","c":1}`), lines("{", `  "a": 'x,`, `  "b": "it's",`, '  "c": 1', "}"));
  assert.equal(json("[`a,1]"), lines("[", "  `a,", "  1", "]"));
  assert.equal(json('{"u":http://x/y,"c":#fff,"d":/*,"e":1/2}'), lines("{", '  "u": http: //x/y,', '  "c": #fff,', '  "d": /*,', '  "e": 1/2', "}"));
  // Read as a string up to the line's end at most.
  assert.equal(json(`['a,\n1,'b']`), lines("[", "  'a,", "  1,", "  'b'", "]"));
});

test("a prefix that keeps JSON from running as a script stays as it is", () => {
  assert.equal(json(")]}'\n\n[1]"), lines(")]}'", "", "[", "  1", "]"));
  assert.equal(json(")]}',\r\n[1]"), ")]}',\r\n[\n  1\n]");
});

test("JSON with many quotes, slashes and comments that never close is read in one pass", () => {
  const parts = ["'", "['", "[`", "'\\", ",'a ", "//", "/ /*", "#", " #", "['a\\'", '"\\', "[/", "/*"];
  const ms = cpuMs(() => parts.forEach((part) => json(part.repeat(50_000))));
  assert.ok(ms < 8000, `${Math.round(ms)} ms`);
});

const ndjson = (text) => prettify(text, "ndjson");

test("NDJSON keeps other strings and comments whole, within their record", () => {
  assert.equal(ndjson(`{"a":'x  y, z'}\n{"b":'x,"c":1}\n// a,  b\n{"u":http://x,"d":1}`), lines("{", `  "a": 'x  y, z'`, "}", "{", `  "b": 'x,`, '  "c": 1', "}", "// a,  b", "{", '  "u": http: //x,', '  "d": 1', "}"));
});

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

test("changing anything but whitespace is a failure", () => {
  for (const changed of ["ab d", "ab cd e", "ab c", "", "a\u00a0b cd"]) {
    withFormatter(() => changed, () => assert.throws(() => prettify("ab cd", "faulty"), /more than whitespace/));
  }
  withFormatter(() => "\ta\nb\r\ncd ", () => assert.equal(prettify("ab cd", "faulty"), "\ta\nb\r\ncd "));
});

test("a formatter that fails says so, rather than that there is nothing to change", () => {
  const fail = () => {
    throw new RangeError("Invalid string length");
  };
  withFormatter(fail, () => assert.throws(() => prettify("ab", "faulty"), RangeError));
});

test("a body with no formatter comes back as it is", () => {
  assert.equal(prettify("ab", null), "ab");
  assert.equal(prettify("ab", "toString"), "ab");
});

test("compacting puts JSON back on one line with every token as it was written", () => {
  const minified = '{"id":9007199254740993,"v":1.0,"id":2,"s":"a\\u00e9 : , \\" [ é","n":[[],{},-1E+2]}';
  assert.equal(compact(prettify(minified, "json"), "json"), minified);
  assert.equal(compact('{\n  "a": "x  y",\n  "b": [\n    1\n  ]\n}\n', "json"), '{"a":"x  y","b":[1]}');
});

test("compacting works on JSON that is cut short, and in other quotes", () => {
  assert.equal(compact('{\n  "a": [\n    1,\n    "x\n  y', "json"), '{"a":[1,"x\n  y');
  assert.equal(compact("{\n  'a  b': `c\n  d`,\n  e: 1\n}", "json"), "{'a  b':`c\n  d`,e:1}");
});

test("compacting leaves the prefix before JSON and other formats alone", () => {
  assert.equal(compact(")]}',\n{\n  \"a\": 1\n}", "json"), ")]}',\n{\"a\":1}");
  assert.equal(compact("<a>\n  <b/>\n</a>", "xml"), "<a>\n  <b/>\n</a>");
});

test("a text that will be sent is prettified when it is one JSON value, cut short or not", () => {
  assert.equal(prettifyToSend('{"a":"http://x/#y"}', "json"), lines("{", '  "a": "http://x/#y"', "}"));
  assert.equal(prettifyToSend(")]}',\n[1]", "json"), lines(")]}',", "[", "  1", "]"));
  assert.equal(prettifyToSend("[1", "json"), lines("[", "  1"));
  assert.equal(prettifyToSend("{'q':'x  y, z',é:-1.5e+3}", "json"), lines("{", "  'q': 'x  y, z',", "  é: -1.5e+3", "}"));
});

test("a text that will be sent stays as it is where its whitespace could mean something", () => {
  for (const text of [
    // More than one value: NDJSON, a length ahead of a record, JSONP, a second request.
    '{"a":1}\n{"b":2}\n', "[1]\r\n[2]", 'null\n{"a":1}', '1\n2', '"a"\n[ 1 ]', '123\n[ 1 ]', '{"a": 1}{"b": 2}', 'cb({"a": 1})',
    "for(;;);[ 1 ]", '{"a": 1}GET /x HTTP/1.1\r\nHost: y', "5\r\n[ 1 ]\r\n0\r\n\r\n",
    // Comments.
    '{"a":1, // x, y\n"b":2}', '{\n  "a": 1, // one, two\n  "b": 2\n}', "[\n  1, # one\n  2\n]", "[\n  1 /* a */\n]", "[ 1 /* a ]",
    // Text that no reader of JSON takes, such as an injection without quotes.
    '{"id": 1 OR\t1=1, "b": 2}', "[1 000, 2]", '["a" "b"]', "{'a': 'it's  x, y'}", '{"a": <b>x, y</b>}', '{"a": f(1, 2)}', "['a, 1]", '{"a": 1}}',
  ]) {
    assert.equal(prettifyToSend(text, "json"), text);
    assert.equal(compact(text, "json"), text);
  }
});

test("prettifying JSON twice equals once, with other quotes and comments too, and only whitespace changes", () => {
  const PARTS = ["{", "}", "[", "]", ",", ":", '"', "'", "`", "\\", " ", "  ", "\n", "\r\n", "a", "1", "//", "/*", "*/", "/", "#", ")]}'", '"k  1"', "'v  2'", ";"];
  let seed = 7;
  const random = (n) => (seed = (seed * 48271) % 2147483647) % n;
  const solid = (text) => text.replace(/[\t-\r ]+/g, "");
  for (let n = 0; n < 10_000; n++) {
    const text = Array.from({ length: 1 + random(20) }, () => PARTS[random(PARTS.length)]).join("");
    for (const format of ["json", "ndjson"]) {
      const once = FORMATTERS[format](text);
      assert.equal(solid(once), solid(text), JSON.stringify(text));
      // The breaks it adds can put a line end after a `//` that had none.
      if (format === "json" && !/#|\/\//.test(text)) assert.equal(FORMATTERS[format](once), once, JSON.stringify(text));
    }
  }
});

test("leading BOM, surrogate pairs, U+FFFD, and lone surrogates round-trip losslessly across byte-backed formatters", () => {
  const cases = [
    ["json", '\ufeff{"emoji":"😀","rep":"\ufffd","lone":"\ud800x"}'],
    ["xml", '\ufeff<a><b>😀</b><c>\ufffd\ud800</c></a>'],
    ["html", '\ufeff<div><p>😀 \ufffd \ud800</p></div>'],
    ["js", '\ufeffvar a="😀\ufffd\ud800";b=1;'],
    ["css", '\ufeffa{content:"😀\ufffd\ud800";color:red}'],
  ];
  for (const [format, input] of cases) {
    const out = prettify(input, format);
    assert.ok(out.startsWith("\ufeff"), `${format} kept leading BOM`);
    assert.ok(out.includes("😀"), `${format} kept surrogate pair`);
    assert.ok(out.includes("\ufffd"), `${format} kept U+FFFD`);
    assert.ok(out.includes("\ud800"), `${format} kept lone surrogate`);
  }
});
