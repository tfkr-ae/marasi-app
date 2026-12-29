package com.wails.app;

import android.annotation.SuppressLint;
import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.RectF;
import android.graphics.Region;
import android.os.Build;
import android.util.Base64;
import android.view.MotionEvent;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import androidx.annotation.NonNull;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.ProfileStore;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import androidx.webkit.WebViewRenderProcess;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.util.Collections;
import java.util.HashMap;
import java.util.Map;

/**
 * Marasi: each extension interface's own web view, over the app's, or behind it
 * while it doesn't show. Android runs all web views of a profile in one process,
 * so each has a profile of its own: one that hangs can't hold up the app's page.
 *
 * The page asks for them over WailsMessageListener, and gives and gets only
 * texts (frontend/src/lib/androidNative.js, extensions/interface/wire.js). All
 * of it runs on the main thread.
 */
final class InterfaceViews {
    /** What the page in a view calls to say something (relay.js). */
    private static final String NAME = "marasiView";

    private final FrameLayout container;
    private final WebView app;
    private final Map<String, Pane> open = new HashMap<>();

    InterfaceViews(FrameLayout container, WebView app) {
        this.container = container;
        this.app = app;
    }

    /** Whether `kind` is a message for here, which it then answers. */
    boolean handle(String kind, String rest, JavaScriptReplyProxy reply) {
        if (!kind.startsWith("view")) return false;
        String[] parts = rest.split("\n", 2);
        String id = parts[0];
        String given = parts.length > 1 ? parts[1] : "";
        if (kind.equals("viewOpen")) {
            try {
                open(id, given, reply);
            } catch (RuntimeException e) {
                close(id);
                answer(reply, id, "failed", String.valueOf(e.getMessage()));
            }
            return true;
        }
        if (kind.equals("viewCloseAll")) {
            for (String each : open.keySet().toArray(new String[0])) close(each);
            return true;
        }
        Pane pane = open.get(id);
        if (pane == null) return true;
        switch (kind) {
            case "viewSay":
                if (pane.reply != null) pane.reply.postMessage(given);
                break;
            case "viewPlace":
                place(pane, given);
                break;
            case "viewFocus":
                ("true".equals(given) ? pane.view : app).requestFocus();
                break;
            case "viewPicture":
                answer(reply, id, "picture", pictureOf(pane));
                break;
            case "viewClose":
                close(id);
                break;
        }
        return true;
    }

    private static void answer(JavaScriptReplyProxy reply, String id, String what, String value) {
        try {
            reply.postMessage(new JSONObject().put("view", id).put(what, value).toString());
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void open(String id, String page, JavaScriptReplyProxy reply) {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)) {
            throw new IllegalStateException("Update Android System WebView");
        }
        Pane pane = new Pane(container.getContext(), freeProfile());
        open.put(id, pane);
        WebView view = pane.view;
        WebSettings settings = view.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setTextZoom(100);
        view.setWebViewClient(new WebViewClient() {
            // Nothing takes the view anywhere else. Its page isn't asked about.
            @Override
            public boolean shouldOverrideUrlLoading(WebView of, WebResourceRequest request) {
                return true;
            }

            // Else Android ends the app with it.
            @Override
            public boolean onRenderProcessGone(WebView of, RenderProcessGoneDetail detail) {
                return true;
            }
        });
        WebViewCompat.addWebMessageListener(view, NAME, Collections.singleton("*"),
                (from, message, origin, isMainFrame, back) -> {
                    if (!isMainFrame || message.getData() == null) return;
                    // The way back. Running a script would count as a click.
                    pane.reply = back;
                    answer(reply, id, "text", message.getData());
                });
        // The app keeps it clear of the bars and the keyboard.
        ViewCompat.setOnApplyWindowInsetsListener(view, (of, insets) -> WindowInsetsCompat.CONSUMED);
        // The first child is drawn first, so it is behind the app's page.
        container.addView(pane, 0, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        view.loadDataWithBaseURL(null, page, "text/html", "UTF-8", null);
    }

    /** The first profile no open view has. They stay on the phone, so there are only as many as were open at once. */
    private String freeProfile() {
        for (int i = 1; ; i++) {
            String name = "interface-" + i;
            boolean taken = false;
            for (Pane pane : open.values()) taken |= pane.profile.equals(name);
            if (!taken) return name;
        }
    }

    private void place(Pane pane, String text) {
        try {
            JSONObject place = new JSONObject(text);
            double page = place.getDouble("page");
            if (page <= 0) return;
            double scale = app.getWidth() / page;
            double x = place.getDouble("x"), y = place.getDouble("y");
            double width = place.getDouble("width"), height = place.getDouble("height");
            if (width > 0 && height > 0) {
                int left = (int) Math.round(x * scale), top = (int) Math.round(y * scale);
                FrameLayout.LayoutParams at = new FrameLayout.LayoutParams(
                        (int) Math.round((x + width) * scale) - left, (int) Math.round((y + height) * scale) - top);
                at.leftMargin = left;
                at.topMargin = top;
                pane.setLayoutParams(at);
            }
            JSONArray given = place.getJSONArray("holes");
            RectF[] holes = new RectF[given.length()];
            for (int i = 0; i < holes.length; i++) {
                JSONArray hole = given.getJSONArray(i);
                holes[i] = new RectF((float) (hole.getDouble(0) * scale), (float) (hole.getDouble(1) * scale),
                        (float) (hole.getDouble(2) * scale), (float) (hole.getDouble(3) * scale));
            }
            pane.cut(holes);
            if (place.getBoolean("shown")) {
                if (container.getChildAt(container.getChildCount() - 1) != pane) pane.bringToFront();
            } else if (container.indexOfChild(pane) > container.indexOfChild(app)) {
                app.bringToFront();
            }
        } catch (JSONException e) {
            throw new IllegalArgumentException(e);
        }
    }

    private static String pictureOf(Pane pane) {
        if (pane.getWidth() == 0 || pane.getHeight() == 0) return "";
        Bitmap bitmap = Bitmap.createBitmap(pane.getWidth(), pane.getHeight(), Bitmap.Config.ARGB_8888);
        pane.view.draw(new Canvas(bitmap));
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        bitmap.compress(Bitmap.CompressFormat.JPEG, 85, out);
        bitmap.recycle();
        return "data:image/jpeg;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP);
    }

    private void close(String id) {
        Pane pane = open.remove(id);
        if (pane == null) return;
        container.removeView(pane);
        // A stuck one wouldn't end by itself, and its profile is used again.
        if (WebViewFeature.isFeatureSupported(WebViewFeature.GET_WEB_VIEW_RENDERER)
                && WebViewFeature.isFeatureSupported(WebViewFeature.WEB_VIEW_RENDERER_TERMINATE)) {
            WebViewRenderProcess process = WebViewCompat.getWebViewRenderProcess(pane.view);
            if (process != null) process.terminate();
        }
        pane.removeAllViews();
        pane.view.destroy();
    }

    /** Holds a view, and leaves out its holes: they aren't drawn, and a touch in one goes to what is below. */
    @SuppressLint("ViewConstructor")
    private static final class Pane extends FrameLayout {
        final WebView view;
        final String profile;
        JavaScriptReplyProxy reply;
        private RectF[] holes = {};

        Pane(@NonNull Context context, String profile) {
            super(context);
            this.profile = profile;
            ProfileStore.getInstance().getOrCreateProfile(profile);
            view = new WebView(context);
            // Before anything else is done with it.
            WebViewCompat.setProfile(view, profile);
            addView(view, new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT));
        }

        void cut(RectF[] holes) {
            this.holes = holes;
            invalidate();
        }

        @Override
        protected void dispatchDraw(@NonNull Canvas canvas) {
            int saved = canvas.save();
            for (RectF hole : holes) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) canvas.clipOutRect(hole);
                else canvas.clipRect(hole, Region.Op.DIFFERENCE);
            }
            super.dispatchDraw(canvas);
            canvas.restoreToCount(saved);
        }

        @Override
        public boolean dispatchTouchEvent(MotionEvent event) {
            if (event.getActionMasked() == MotionEvent.ACTION_DOWN) {
                for (RectF hole : holes) if (hole.contains(event.getX(), event.getY())) return false;
            }
            return super.dispatchTouchEvent(event);
        }
    }
}
