// Android's Back (MainActivity.handleBack asks window.marasiBack): it
// closes the open sheet first, as Escape does; then goes back a page; then,
// from Home with nowhere to go back to, it lets the app go to the
// background. Returns whether the app handled it.
//
// - `closeTop()` closes the top modal, drawer or menu (closeTopOverlay),
//   returning whether there was one.
// - `askBack(leave)` asks a visible rig interface with an `on_back` handler
//   before navigating away, returning true synchronously if the interface took
//   over and will invoke `leave()` when it declines or times out.
// - `historyIndex` is SvelteKit's place in the session history (0 at the
//   first page the app showed).
// - `path` is the current page; `back()` and `home()` go back a page or to
//   Home.
export function androidBack({ closeTop, historyIndex, path, back, home, askBack }) {
	if (closeTop()) return true;
	const leave = () => {
		if (historyIndex > 0) {
			back();
			return true;
		}
		if (path !== "/") {
			home();
			return true;
		}
		return false;
	};
	if (askBack?.(leave)) return true;
	return leave();
}
