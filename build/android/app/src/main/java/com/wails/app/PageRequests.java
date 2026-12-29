package com.wails.app;

import android.net.Uri;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;

import java.io.ByteArrayInputStream;
import java.util.Collections;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * Marasi: which requests the web view's page and its frames may make. The web
 * view doesn't say which frame a request came from, so a rule for frames
 * holds for the page as well.
 */
final class PageRequests {
    // An event too large to run as a script: Wails parks it under a random id,
    // and the page fetches it once. The id reaches only the main frame.
    private static final Pattern PARKED_EVENT = Pattern.compile("/wails/eventpayload/[0-9a-f]{32}");

    // The bundled tools the app itself shows in a frame (ChefFrame.svelte).
    private static final String TOOLS = "/tools/";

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

    /**
     * Whether this loads a page into a frame. WebViewClient hands frames'
     * http(s) navigations only to shouldInterceptRequest, where nothing but
     * the Accept header tells them from a page's other requests.
     */
    static boolean isFrameNavigation(WebResourceRequest request) {
        if (request.isForMainFrame()) return false;
        Map<String, String> headers = request.getRequestHeaders();
        if (headers == null) return false;
        for (Map.Entry<String, String> header : headers.entrySet()) {
            if ("Accept".equalsIgnoreCase(header.getKey())) {
                return header.getValue() != null && header.getValue().startsWith("text/html");
            }
        }
        return false;
    }

    /** Whether a frame may load `url`, given whether it is on the app's own origin. */
    static boolean isFramePage(Uri url, String method, boolean ownOrigin) {
        String path = url.getPath();
        return ownOrigin && "GET".equals(method) && path != null
                && path.startsWith(TOOLS) && !isDisguised(path);
    }

    /**
     * Whether this is Interactsh's page (Interact.svelte), the one page of
     * another site the app shows in a frame. MainActivity allows it only while
     * the network is open, so while no extension's interface runs.
     */
    static boolean isInteractsh(Uri url, String method) {
        return "GET".equals(method) && "https".equals(url.getScheme())
                && "app.interactsh.com".equals(url.getAuthority());
    }

    /** Whether a frame may load a page that isn't http(s): only the app's own blobs, such as a PDF artifact. */
    static boolean isOwnBlob(Uri url, String origin) {
        return url.toString().startsWith("blob:" + origin + "/");
    }

    static WebResourceResponse refused() {
        return empty(403, "Forbidden");
    }

    /** A 204 cancels a navigation and leaves the frame's page as it was. */
    static WebResourceResponse stay() {
        return empty(204, "No Content");
    }

    static WebResourceResponse empty(int status, String reason) {
        return new WebResourceResponse("text/plain", "UTF-8", status, reason,
                Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
    }
}
