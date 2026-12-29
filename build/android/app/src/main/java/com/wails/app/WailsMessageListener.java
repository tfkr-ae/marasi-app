package com.wails.app;

import android.net.Uri;
import android.util.Log;
import android.webkit.WebView;

import androidx.annotation.NonNull;
import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.WebMessageCompat;
import androidx.webkit.WebViewCompat;

import org.json.JSONObject;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;

/**
 * Marasi: the page's only way to native code, in place of Wails'
 * WailsJSBridge. addJavascriptInterface puts its object in every frame of the
 * web view, whatever its origin. This listener exists only on the app's own
 * origin, and answers only the main frame. frontend/src/lib/androidNative.js
 * is the page's side and lists the messages.
 */
class WailsMessageListener implements WebViewCompat.WebMessageListener {
    /** The object's name in the page. */
    static final String NAME = "marasiNative";

    private static final String TAG = "WailsMessageListener";
    // Marasi: bounded pool with core timeout avoids unbounded OS thread creation under bursts.
    private static final ExecutorService executor = createExecutor();

    /** What the page asks of the activity. Called on the main thread. */
    interface Actions {
        void scanQr();

        void setLightBars(boolean light);
    }

    private final WailsBridge bridge;
    private final Actions actions;
    private final InterfaceViews views;

    WailsMessageListener(WailsBridge bridge, Actions actions, InterfaceViews views) {
        this.bridge = bridge;
        this.actions = actions;
        this.views = views;
    }

    private static ExecutorService createExecutor() {
        int maxThreads = Math.max(4, Math.min(16, Runtime.getRuntime().availableProcessors() * 2));
        ThreadPoolExecutor pool = new ThreadPoolExecutor(
                maxThreads,
                maxThreads,
                30L,
                TimeUnit.SECONDS,
                new LinkedBlockingQueue<>()
        );
        pool.allowCoreThreadTimeOut(true);
        return pool;
    }

    @Override
    public void onPostMessage(@NonNull WebView view, @NonNull WebMessageCompat message,
                              @NonNull Uri sourceOrigin, boolean isMainFrame,
                              @NonNull JavaScriptReplyProxy reply) {
        String text = message.getData();
        if (!isMainFrame || text == null) {
            Log.w(TAG, "Refused a message from " + (isMainFrame ? "" : "a frame of ") + sourceOrigin);
            return;
        }
        String[] parts = text.split("\n", 2);
        String rest = parts.length > 1 ? parts[1] : "";
        switch (parts[0]) {
            case "call":
                call(view, rest, reply);
                break;
            case "message":
                executor.execute(() -> bridge.handleMessage(rest));
                break;
            case "scanQr":
                actions.scanQr();
                break;
            case "setLightBars":
                actions.setLightBars("true".equals(rest));
                break;
            default:
                if (!views.handle(parts[0], rest, reply)) Log.w(TAG, "Unknown message: " + parts[0]);
        }
    }

    // Runs a Wails runtime call off the main thread and answers it with its
    // id. The response is JSON already, so it goes in as it is.
    private void call(WebView view, String rest, JavaScriptReplyProxy reply) {
        int end = rest.indexOf('\n');
        if (end < 0) return;
        String id = rest.substring(0, end);
        String payload = rest.substring(end + 1);
        executor.execute(() -> {
            String answer = "{\"id\":" + JSONObject.quote(id)
                    + ",\"response\":" + bridge.handleRuntimeCall(payload) + "}";
            view.post(() -> reply.postMessage(answer));
        });
    }
}
