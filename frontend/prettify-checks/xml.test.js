import test from "node:test";
import assert from "node:assert/strict";
import { readXml, xmlDifference } from "./xml.js";

const difference = (text, pretty) => xmlDifference(readXml(text), pretty);

test("whitespace may come and go between the elements of an element without text, and around the root", () => {
  assert.equal(difference("<!--x--><a><b>c</b><!--d--><e/></a>", "<!--x-->\n<a>\n  <b>c</b>\n  <!--d-->\n  <e/>\n</a>"), null);
  assert.equal(difference("<a>\n\n <b/></a>", "<a><b/></a>"), null);
});

test("whitespace that is text is a difference", () => {
  assert.match(difference("<a><b>c</b></a>", "<a><b> c</b></a>"), /was text "c"/);
  assert.match(difference("<a>c<b/><d/></a>", "<a>c<b/> <d/></a>"), /now text " "/);
  assert.match(difference("<a>c <b/> <d/></a>", "<a>c <b/><d/></a>"), /was text " "/);
  assert.match(difference("<a>c<b><d/></b></a>", "<a>c<b>\n<d/></b></a>"), /now text/);
  assert.match(difference("<a><b> </b></a>", "<a><b></b></a>"), /was text " "/);
  assert.match(difference("<a><b/><![CDATA[c]]></a>", "<a><b/> <![CDATA[c]]></a>"), /was CDATA/);
  assert.match(difference("<!DOCTYPE a [<!ENTITY e 'f'>]><a>&e;<b/></a>", "<!DOCTYPE a [<!ENTITY e 'f'>]><a>&e; <b/></a>"), /now text " "/);
});

test("whitespace where xml:space says to keep it is a difference", () => {
  assert.match(difference('<a xml:space="preserve"><b><c/></b></a>', '<a xml:space="preserve"><b> <c/></b></a>'), /now text " "/);
  const type = "<!DOCTYPE a [<!ELEMENT a ANY><!ATTLIST a xml:space CDATA 'preserve'>]>";
  assert.match(difference(`${type}<a><b/></a>`, `${type}<a> <b/></a>`), /now text " "/);
});

test("anything else that changes is a difference", () => {
  assert.match(difference('<a b="1  2"/>', '<a b="1 2"/>'), /node 0 was/);
  assert.match(difference("<a><!--b--></a>", "<a><!--b --></a>"), /was comment/);
  assert.match(difference("<a><?b c?></a>", "<a><?b  d?></a>"), /was XmlProc/);
  assert.match(difference("<a/>", " <?xml version='1.0'?><a/>"), /unreadable/);
});
