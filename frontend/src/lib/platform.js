// Which platform the app runs on, asked of Go once when the app loads (the
// layout registers the Connections modal, which imports this): "desktop"
// until Go answers, and when the question fails.
//
// Two questions, kept apart:
// - `mobile`: a phone or tablet app (iOS, Android). It runs no Marasi CLI,
//   no Chrome and no app updater of its own, pairs with a remote service,
//   and takes the touch layout. The root element gets the `mobile` class,
//   for the touch-only CSS.
// - `platform`: which one, for the few things that differ between them
//   (the share sheet, the QR scanner). The root element gets its name as a
//   class too (`ios`, `android`).
// Nothing changes on the desktop.
import { derived, readable, writable } from "svelte/store";
import { platformOS } from "./runtime.js";
import { OpensWindows } from "./bindings/github.com/tfkr-ae/marasi-app/app.js";

const MOBILE_OS = new Set(["ios", "android"]);

/** Maps Go's OS (runtime.GOOS) to "ios", "android" or "desktop". */
export function platformOf(os) {
	return MOBILE_OS.has(os) ? os : "desktop";
}

/** Resolves to "ios", "android" or "desktop"; "desktop" when Go can't say. */
export const platformCheck = platformOS()
	.then(platformOf)
	.catch(() => "desktop");

/** Resolves to whether this is the iOS or Android app. */
export const mobileCheck = platformCheck.then((name) => name !== "desktop");

const store = writable("desktop");
platformCheck.then((name) => {
	store.set(name);
	if (name !== "desktop" && typeof document !== "undefined") {
		document.documentElement.classList.add("mobile", name);
	}
});

/** "ios", "android" or "desktop". */
export const platform = { subscribe: store.subscribe };

/** Whether this is the iOS or Android app. */
export const mobile = derived(store, (name) => name !== "desktop");

/** ⌘K actions the mobile app leaves out: Chrome, updates, and desktop agent skill install. */
export const MOBILE_HIDDEN_ACTIONS = new Set([
	"global.start-chrome",
	"global.check-for-updates",
	"global.install-rig-skill",
]);

/**
 * Menu groups whose description names what the mobile app leaves out, by
 * group id ("<context>.<group>"), with what the mobile app says instead.
 */
export const MOBILE_GROUP_DESCRIPTIONS = { "global.browser": "The certificate and intercept" };

/** Settings sections the mobile app leaves out: Chrome, and the app and CLI updaters. */
export const MOBILE_HIDDEN_SECTIONS = new Set(["browser", "updates"]);

/** Settings sections only the iOS app has (currently none; Rigging shows approvals everywhere and Rig interfaces on iOS). */
export const IOS_ONLY_SECTIONS = new Set();

/**
 * The narrow mobile layout's media query: the iPhone Duo folded, a phone.
 * Under it the bottom bar replaces the app rail and side-by-side panes
 * become tabs. app.css and the components' styles use the same 40rem.
 */
export const COMPACT_QUERY = "(max-width: 40rem)";

const narrow = readable(false, (set) => {
	if (typeof window === "undefined" || !window.matchMedia) return;
	const query = window.matchMedia(COMPACT_QUERY);
	set(query.matches);
	const onChange = (event) => set(event.matches);
	query.addEventListener?.("change", onChange);
	return () => query.removeEventListener?.("change", onChange);
});

/** Whether the viewport is at phone width (`<= 40rem`, desktop or mobile). */
export const compactWidth = narrow;

/** Whether the app is a phone-width mobile layout (`mobile` under COMPACT_QUERY). */
export const phoneWidth = derived([mobile, narrow], ([$mobile, $narrow]) => $mobile && $narrow);

/**
 * Whether the app offers CyberChef: from tablet width up, never at phone
 * width. The one place that decides it: the bar, the rail, ⌘K, the Ledger
 * drawer, the editors' Send to CyberChef and the page itself all read this.
 */
export const chefShown = derived(phoneWidth, ($phoneWidth) => !$phoneWidth);

/** ⌘K actions that need CyberChef, left out while chefShown is false. */
export const CHEF_ACTIONS = new Set(["global.go-cyberchef", "global.send-to-cyberchef"]);

/** ⌘K actions that open another window, left out while windowsShown is false. */
export const WINDOW_ACTIONS = new Set(["global.new-window", "global.open-in-new-window"]);

const opensWindows = writable(false);
// Asked of Go (OpensWindows): the desktop app opens more connection
// windows; iOS, Android and the -tags server build keep one.
OpensWindows()
	.then((answer) => opensWindows.set(Boolean(answer)))
	.catch(() => opensWindows.set(false));

/** Whether the app offers New Window and Open in New Window. */
export const windowsShown = { subscribe: opensWindows.subscribe };

/** Whether ⌘K leaves out `actionId` given `mobile`, `chefShown` and `windows` (windowsShown). */
export function hiddenInMenu(actionId, { mobile, chefShown, windows = true }) {
	return (
		(mobile && MOBILE_HIDDEN_ACTIONS.has(actionId)) ||
		(!chefShown && CHEF_ACTIONS.has(actionId)) ||
		(!windows && WINDOW_ACTIONS.has(actionId))
	);
}
