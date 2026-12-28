// Runs at document start in every frame. WebRTC ignores a page's Content
// Security Policy, so outside the app's own page its constructors go before
// any page script can reach them (docs/agents/maps/marasi-service.md).
(() => {
	if (window === window.top) return;
	for (const name of Object.getOwnPropertyNames(window)) {
		if (/^(webkit)?RTC/.test(name)) delete window[name];
	}
})();
