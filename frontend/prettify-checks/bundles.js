// Real files the formatters are checked on beside the suites, which are
// mostly small ones. From npm, pinned by version and the registry's sha512.
import { PACKAGES } from "../prettify-bench/bodies.js";

const npm = (name, version, integrity) => ({ tarball: `https://registry.npmjs.org/${name}/-/${name.split("/").pop()}-${version}.tgz`, integrity });
const vue = npm("vue", "3.5.13", "sha512-wmeiSMxkZCSc+PM2w2VRsOYAZC8GdipNFRTsLSfodVqI9mbejKeXEGr8SckuLnrQPGe3oJN5c3K0vpoU9q/wCQ==");
const bootstrap = npm("bootstrap", "5.3.3", "sha512-8HLCdWgyoMguSO9o+aH+iuZ+aht+mzW0u3HIMzVu7Srrpv7EBBxTnrFlSCskwdY1+EOFQSm7uMJhNQHkdPcmjg==");

// `cuts`: how many places each is cut at. A large file takes long for each.
export const JS_BUNDLES = [
	{ label: "jQuery 3.7.1", ...PACKAGES.jquery, goal: "script", cuts: 2000 },
	{ label: "ECharts 5.6.0", ...PACKAGES.echarts, goal: "script", cuts: 100 },
	{ label: "Mermaid 11.4.1", ...PACKAGES.mermaid, goal: "script", cuts: 30 },
	{
		label: "React DOM 18.3.1",
		...npm("react-dom", "18.3.1", "sha512-5m4nQKp+rZRb09LNH59GM4BxTh9251/ylbKIbpe7TpGxfJ+9kv6BLkLBXIjjspbgbnIBNqlI23tRnTWT0snUIw=="),
		file: "package/umd/react-dom.production.min.js",
		goal: "script",
		cuts: 1000,
	},
	{
		label: "Lodash 4.17.21",
		...npm("lodash", "4.17.21", "sha512-v2kDEe57lecTulaDIuNTPy3Ry4gLGJ6Z1O3vE1krgXZNrsQ+LFTGHVxVjcXPs17LhbZVGedAJv8XZ1tvj5FvSg=="),
		file: "package/lodash.min.js",
		goal: "script",
		cuts: 1000,
	},
	{
		label: "three.js r171 (module)",
		...npm("three", "0.171.0", "sha512-Y/lAXPaKZPcEdkKjh0JOAHVv8OOnv/NDJqm0wjfCzyQmfKxV7zvkwsnBgPBKTzJHToSOhRGQAGbPJObT59B/PQ=="),
		file: "package/build/three.module.min.js",
		goal: "module",
		cuts: 200,
	},
	{ label: "Vue 3.5.13", ...vue, file: "package/dist/vue.global.prod.js", goal: "script", cuts: 500 },
	{ label: "Vue 3.5.13, not minified", ...vue, file: "package/dist/vue.global.js", goal: "script", cuts: 200 },
];

export const CSS_BUNDLES = [
	{ label: "Bootstrap 5.3.3", ...bootstrap, file: "package/dist/css/bootstrap.min.css", cuts: 500 },
	{ label: "Bootstrap 5.3.3, not minified", ...bootstrap, file: "package/dist/css/bootstrap.css", cuts: 200 },
	{
		label: "Animate.css 4.1.1",
		...npm("animate.css", "4.1.1", "sha512-+mRmCTv6SbCmtYJCN4faJMNFVNN5EuCTTprDTAo7YzIGji2KADmakjVA3+8mVDkZ2Bf09vayB35lSQIex2+QaQ=="),
		file: "package/animate.min.css",
		cuts: 500,
	},
	{
		label: "Font Awesome 6.7.2",
		...npm("@fortawesome/fontawesome-free", "6.7.2", "sha512-JUOtgFW6k9u4Y+xeIaEiLr3+cjoUPiAuLXoyKOJSia6Duzb7pq+A76P9ZdPDoAoxHdHzq6gE9/jKBGXlZT8FbA=="),
		file: "package/css/all.min.css",
		cuts: 500,
	},
];

const fontAwesome = CSS_BUNDLES.at(-1);
export const XML_FILES = ["solid", "brands"].map((name) => ({ ...fontAwesome, label: `Font Awesome 6.7.2, ${name}.svg`, file: `package/sprites/${name}.svg`, cuts: 100 }));
