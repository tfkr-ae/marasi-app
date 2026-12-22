import test from "node:test";
import assert from "node:assert/strict";
import { FORMATTERS } from "./formatters.js";

/** Checks how `source` is laid out, and that prettifying it again changes nothing. */
function laysOut(source, ...expected) {
  const pretty = FORMATTERS.xml(source);
  assert.equal(pretty, expected.join("\n"));
  assert.equal(FORMATTERS.xml(pretty), pretty);
}

test("XML on one line gets a line per element, and text stays with its element", () => {
  laysOut(
    '<?xml version="1.0"?><!DOCTYPE a [<!ENTITY e "]>"><!-- \' -->]><a x="1>2"><b>text</b><c/><d></d><e><f>1</f></e></a>',
    '<?xml version="1.0"?>',
    `<!DOCTYPE a [<!ENTITY e "]>"><!-- ' -->]>`,
    '<a x="1>2">',
    "  <b>text</b>",
    "  <c/>",
    "  <d></d>",
    "  <e>",
    "    <f>1</f>",
    "  </e>",
    "</a>",
  );
});

test("an element with text beside its elements stays as it is, with all that is in it", () => {
  laysOut("<a><b>one <c><d/><e/></c>\n two</b><f/></a>", "<a>", "  <b>one <c><d/><e/></c>\n two</b>", "  <f/>", "</a>");
  laysOut("<a><b>&e;<c/></b><b><c/><![CDATA[ ]]></b></a>", "<a>", "  <b>&e;<c/></b>", "  <b><c/><![CDATA[ ]]></b>", "</a>");
});

test("an element that holds nothing but whitespace, comments or instructions stays as it is", () => {
  laysOut("<a><b> \n </b><c><!-- d --></c><e> <?f g?></e></a>", "<a>", "  <b> \n </b>", "  <c><!-- d --></c>", "  <e> <?f g?></e>", "</a>");
});

test("xml:space=\"preserve\" is respected, in the document type too", () => {
  laysOut("<a><b xml:space='preserve'><c/><d><e/></d></b><f><g/></f></a>", "<a>", "  <b xml:space='preserve'><c/><d><e/></d></b>", "  <f>", "    <g/>", "  </f>", "</a>");
  const declared = "<!DOCTYPE a [<!ATTLIST a xml:space (default|preserve) 'preserve'>]><a><b/><b/></a>";
  laysOut(declared, declared);
});

test("CDATA, comments and instructions come through unchanged", () => {
  laysOut("<a><b><![CDATA[<c>  ]] ></c>]]></b><!-- <d>\n  -- ><e> --><?f <g> ?><h/></a>", "<a>", "  <b><![CDATA[<c>  ]] ></c>]]></b>", "  <!-- <d>\n  -- ><e> -->", "  <?f <g> ?>", "  <h/>", "</a>");
});

test("XML that is already indented gets the app's indentation, one blank line at most, and keeps comments on their line", () => {
  laysOut("<a>\r\n\t<b/> <!-- c -->\r\n\r\n\r\n\t<d>\r\n\t\t<e/>\r\n\t</d>\r\n</a>\r\n", "<a>", "  <b/> <!-- c -->", "", "  <d>", "    <e/>", "  </d>", "</a>");
});

test("truncated and invalid XML is laid out as far as it goes", () => {
  laysOut('<a><b>c</b><d e="f  ', "<a>", "  <b>c</b>", '  <d e="f  ');
  laysOut("<a><b/><!-- c  ", "<a>", "  <b/>", "  <!-- c  ");
  laysOut("<a><b/><c>d  ", "<a>", "  <b/>", "  <c>d  ");
  laysOut("<a><b><c/></a><d/></e>", "<a>", "  <b>", "    <c/>", "</a>", "<d/>", "</e>");
  laysOut("<a>1 < 2<b/></a>", "<a>1 < 2<b/></a>");
});

test("whitespace ahead of an XML declaration, which makes it invalid, stays", () => {
  laysOut(' \n<?xml version="1.0"?><a/>', ' \n<?xml version="1.0"?>', "<a/>");
  laysOut(" \n<a/>", "<a/>");
});

test("very many stray end tags and very deep elements don't slow it down", () => {
  const deep = "<a>".repeat(50_000) + "</b>".repeat(50_000);
  assert.equal(FORMATTERS.xml(deep).replace(/\s/g, ""), deep);
});
