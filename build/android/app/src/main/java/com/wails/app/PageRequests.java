package com.wails.app;

import android.webkit.WebResourceResponse;

import java.io.ByteArrayInputStream;
import java.util.Collections;
import java.util.regex.Pattern;

/**
 * Marasi: which requests to the app's own origin are answered. The web view
 * doesn't say which frame a request came from, so each rule holds for the
 * page and its frames.
 */
final class PageRequests {
    // An event too large to run as a script: Wails parks it under a random id,
    // and the page fetches it once. The id reaches only the main frame.
    private static final Pattern PARKED_EVENT = Pattern.compile("/wails/eventpayload/[0-9a-f]{32}");

    private PageRequests() {
    }

    /** Whether Go may answer this /wails/ request. Runtime calls use WailsMessageListener. */
    static boolean isParkedEvent(String path, String method) {
        return "GET".equals(method) && PARKED_EVENT.matcher(path).matches();
    }

    /**
     * Whether a path could still name another one once Go has decoded and
     * cleaned it, which would slip /wails/ past a check here. The app's own
     * files never need this.
     */
    static boolean isDisguised(String path) {
        return path.contains("//") || path.contains("/.") || path.contains("%")
                || path.contains("?") || path.contains("#") || path.contains("\\");
    }

    static WebResourceResponse refused() {
        return empty(403, "Forbidden");
    }

    static WebResourceResponse empty(int status, String reason) {
        return new WebResourceResponse("text/plain", "UTF-8", status, reason,
                Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
    }
}
