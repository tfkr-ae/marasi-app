//go:build !android && !server && !purego && !gtk3

package main

/*
#cgo pkg-config: webkitgtk-6.0
#include <webkit/webkit.h>

static void (*settings_constructed)(GObject *);

// Whether the last settings made have what this file turns off, off.
static gboolean kept_offline = FALSE;

// A page's Content Security Policy doesn't cover <link rel="preconnect"> or
// dns-prefetch, so a frame with no network could still reach a host whose name
// carries data. Each switch has a name for a while: WebKitGTK 2.52 renamed the
// second. Returns whether both were there, and are off.
static gboolean turn_off_preconnect(WebKitSettings *settings) {
	gboolean connections = FALSE, lookups = FALSE;
	WebKitFeatureList *features = webkit_settings_get_all_features();
	for (gsize i = 0; i < webkit_feature_list_get_length(features); i++) {
		WebKitFeature *feature = webkit_feature_list_get(features, i);
		const char *name = webkit_feature_get_identifier(feature);
		gboolean connects = g_str_equal(name, "LinkPreconnect");
		gboolean looks_up = g_str_equal(name, "LinkDNSPrefetch") || g_str_equal(name, "LinkDNSPrefetchEnabled");
		if (!connects && !looks_up) {
			continue;
		}
		webkit_settings_set_feature_enabled(settings, feature, FALSE);
		gboolean off = !webkit_settings_get_feature_enabled(settings, feature);
		connections = connections || (connects && off);
		lookups = lookups || (looks_up && off);
	}
	webkit_feature_list_unref(features);
	return connections && lookups;
}

const char *marasi_interfaces_blocked(void) {
	return kept_offline ? NULL : "";
}

static void settings_constructed_without_webrtc(GObject *settings) {
	if (settings_constructed != NULL) {
		settings_constructed(settings);
	}
	webkit_settings_set_enable_webrtc(WEBKIT_SETTINGS(settings), FALSE);
	kept_offline = turn_off_preconnect(WEBKIT_SETTINGS(settings));
}

// The class is never released, so the change lasts for the app's run.
static void turn_off_webrtc(void) {
	GObjectClass *class = G_OBJECT_CLASS(g_type_class_ref(WEBKIT_TYPE_SETTINGS));
	settings_constructed = class->constructed;
	class->constructed = settings_constructed_without_webrtc;
}
*/
import "C"

import "github.com/wailsapp/wails/v3/pkg/application"

// turnOffFrameWebRTC turns WebRTC off in the settings of every web view Wails
// makes from here on. WebKitGTK has it off by default, but the system's
// WebKitGTK updates under the app, and Wails doesn't set it.
func turnOffFrameWebRTC(*application.Options) {
	C.turn_off_webrtc()
	keepFrameLinksIn()
}
