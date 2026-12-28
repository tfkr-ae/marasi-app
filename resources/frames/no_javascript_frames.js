// Android only, at document start in every frame. A document-start script
// skips the blank document a new frame starts with, and a page can run code
// there with <iframe src="javascript:...">, so WebRTC would still be in reach.
// Requiring Trusted Types refuses javascript: addresses. The page's own
// innerHTML, eval and workers go through the default policy unchanged; a
// frame made by the page has no such policy, so nothing runs in it.
(() => {
	// Only a sandboxed frame has an opaque origin. The app's own tools don't.
	if (window === window.top || window.origin !== "null" || !window.trustedTypes) return;
	const same = (value) => value;
	trustedTypes.createPolicy("default", { createHTML: same, createScript: same, createScriptURL: same });
	// A policy in a meta element counts only inside an HTML document's head,
	// and stays once the element is gone. The parser hasn't made a head yet.
	const root = document.documentElement;
	const xhtml = "http://www.w3.org/1999/xhtml";
	const html = document.createElementNS(xhtml, "html");
	const head = document.createElementNS(xhtml, "head");
	const meta = document.createElementNS(xhtml, "meta");
	meta.setAttribute("http-equiv", "Content-Security-Policy");
	meta.setAttribute("content", "require-trusted-types-for 'script'");
	html.append(head);
	if (root) root.replaceWith(html);
	else document.append(html);
	head.append(meta);
	if (root) html.replaceWith(root);
	else html.remove();
})();
