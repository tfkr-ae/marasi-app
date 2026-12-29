//go:build !android && !server && !purego && !gtk3

package main

/*
#cgo pkg-config: webkitgtk-6.0
#include <webkit/webkit.h>

// What the browser itself does with a link. The app asks before a link of an
// extension's interface opens, but only its click reaches the page: "Download
// Linked File" in the menu, and a drop, would send the address, and what it
// carries, with no question asked.

// Whether an interface is on screen. Without one, all is as WebKitGTK has it.
static gint kept = 0;

static void keep_links_of_interfaces(gboolean keep) { g_atomic_int_set(&kept, keep); }

// Items that take an address somewhere. WebKitGTK doesn't say which frame a
// menu is for, so they go from the app's own page around an interface too.
// What is for text and fields isn't among them.
static gboolean takes_an_address(WebKitContextMenuAction action) {
	switch (action) {
	case WEBKIT_CONTEXT_MENU_ACTION_OPEN_LINK:
	case WEBKIT_CONTEXT_MENU_ACTION_OPEN_LINK_IN_NEW_WINDOW:
	case WEBKIT_CONTEXT_MENU_ACTION_DOWNLOAD_LINK_TO_DISK:
	case WEBKIT_CONTEXT_MENU_ACTION_OPEN_IMAGE_IN_NEW_WINDOW:
	case WEBKIT_CONTEXT_MENU_ACTION_DOWNLOAD_IMAGE_TO_DISK:
	case WEBKIT_CONTEXT_MENU_ACTION_OPEN_FRAME_IN_NEW_WINDOW:
	case WEBKIT_CONTEXT_MENU_ACTION_OPEN_VIDEO_IN_NEW_WINDOW:
	case WEBKIT_CONTEXT_MENU_ACTION_OPEN_AUDIO_IN_NEW_WINDOW:
	case WEBKIT_CONTEXT_MENU_ACTION_DOWNLOAD_VIDEO_TO_DISK:
	case WEBKIT_CONTEXT_MENU_ACTION_DOWNLOAD_AUDIO_TO_DISK:
		return TRUE;
	default:
		return FALSE;
	}
}

static gboolean (*context_menu)(WebKitWebView *, WebKitContextMenu *, WebKitHitTestResult *);

static gboolean context_menu_without_addresses(WebKitWebView *view, WebKitContextMenu *menu, WebKitHitTestResult *hit) {
	GList *next;
	for (GList *item = g_atomic_int_get(&kept) ? webkit_context_menu_get_items(menu) : NULL; item != NULL; item = next) {
		next = item->next;
		if (takes_an_address(webkit_context_menu_item_get_stock_action(item->data))) {
			webkit_context_menu_remove(menu, item->data);
		}
	}
	if (webkit_context_menu_get_n_items(menu) == 0) {
		return TRUE;
	}
	return context_menu != NULL ? context_menu(view, menu, hit) : FALSE;
}

static gboolean (*decide_policy)(WebKitWebView *, WebKitPolicyDecision *, WebKitPolicyDecisionType);

// Where the app's page and its frames may go: the app's own files, blobs and
// written documents, and Interactsh's page (Interact.svelte), as the app writes
// its address. A link dropped on the page, or on a frame that accepts drops,
// would otherwise take the whole window there. WebKitGTK doesn't say which
// frame is to go.
static gboolean may_open(const char *uri) {
	return g_str_has_prefix(uri, "wails:") || g_str_has_prefix(uri, "blob:wails:") || g_str_has_prefix(uri, "about:") ||
		g_str_equal(uri, "https://app.interactsh.com/");
}

static gboolean decide_policy_on_page(WebKitWebView *view, WebKitPolicyDecision *decision, WebKitPolicyDecisionType type) {
	if (g_atomic_int_get(&kept) && type == WEBKIT_POLICY_DECISION_TYPE_NAVIGATION_ACTION) {
		WebKitNavigationAction *action = webkit_navigation_policy_decision_get_navigation_action(WEBKIT_NAVIGATION_POLICY_DECISION(decision));
		if (!may_open(webkit_uri_request_get_uri(webkit_navigation_action_get_request(action)))) {
			webkit_policy_decision_ignore(decision);
			return TRUE;
		}
	}
	return decide_policy != NULL ? decide_policy(view, decision, type) : FALSE;
}

// The class is never released, so the change lasts for the app's run.
static void keep_frame_links_in(void) {
	WebKitWebViewClass *class = WEBKIT_WEB_VIEW_CLASS(g_type_class_ref(WEBKIT_TYPE_WEB_VIEW));
	context_menu = class->context_menu;
	class->context_menu = context_menu_without_addresses;
	decide_policy = class->decide_policy;
	class->decide_policy = decide_policy_on_page;
}
*/
import "C"

func keepFrameLinksIn() { C.keep_frame_links_in() }

func keepLinksOfInterfaces(kept bool) {
	keep := C.gboolean(0)
	if kept {
		keep = 1
	}
	C.keep_links_of_interfaces(keep)
}
