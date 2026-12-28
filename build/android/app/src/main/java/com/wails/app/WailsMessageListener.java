package com.wails.app;

import android.net.Uri;
import android.util.Log;
import android.webkit.WebView;

import androidx.annotation.NonNull;
import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.WebMessageCompat;
import androidx.webkit.WebViewCompat;

import org.json.JSONException;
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

        /** Limits what the web view may reach, then runs `done`. Throws when it can't. */
        void limitNetwork(JSONObject limit, Runnable done) throws JSONException;
    }

    private final WailsBridge bridge;
    private final Actions actions;

    WailsMessageListener(WailsBridge bridge, Actions actions) {
        this.bridge = bridge;
        this.actions = actions;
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
            case "limitNetwork":
                limitNetwork(rest, reply);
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
                Log.w(TAG, "Unknown message: " + parts[0]);
        }
    }

    private void limitNetwork(String rest, JavaScriptReplyProxy reply) {
        int end = rest.indexOf('\n');
        if (end < 0) return;
        String id = "{\"id\":" + JSONObject.quote(rest.substring(0, end)) + ",\"response\":";
        try {
            actions.limitNetwork(new JSONObject(rest.substring(end + 1)),
                    () -> reply.postMessage(id + "{\"ok\":true}}"));
        } catch (JSONException | RuntimeException e) {
            reply.postMessage(id + "{\"ok\":false,\"error\":" + JSONObject.quote(String.valueOf(e.getMessage())) + "}}");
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
