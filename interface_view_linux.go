//go:build !android && !server && !gtk3

package main

import (
	"encoding/base64"
	"errors"
	"fmt"
	"math"
	"slices"
	"strings"
	"sync"
	"unsafe"

	"github.com/ebitengine/purego"
	"github.com/wailsapp/wails/v3/pkg/application"
)

// An extension interface's own web view, on Linux: a second WebKitWebView over
// the app's, in a GtkOverlay put around what the window holds. WebKitGTK gives
// it a process of its own, so nothing in it can hold up the app's page. While it
// doesn't show it is behind that page, since WebKit lets a hidden one sleep.
//
// GTK and WebKitGTK are called from Go here, with purego, from the libraries
// Wails has loaded. All of it runs on the main thread.

const interfaceViewKind = ""

type (
	gtkRectangle struct{ x, y, width, height int32 }
	gskRect      struct{ x, y, width, height float32 }
	gskPoint     struct{ x, y float32 }
	gTypeQuery   struct {
		id                      uintptr
		name                    uintptr
		classSize, instanceSize uint32
	}
)

const (
	gtkOverflowHidden = 1

	webKitNavigation = 0 // WEBKIT_POLICY_DECISION_TYPE_NAVIGATION_ACTION
	webKitResponse   = 2 // WEBKIT_POLICY_DECISION_TYPE_RESPONSE
)

// The C functions used here, under their own names.
var (
	g_free                        func(p uintptr)
	g_object_ref                  func(object uintptr) uintptr
	g_object_ref_sink             func(object uintptr) uintptr
	g_object_unref                func(object uintptr)
	g_object_new                  func(class uintptr, name1 string, value1 uintptr, name2 string, value2 uintptr, end uintptr) uintptr
	g_object_new_with_properties  func(class uintptr, count uint32, names, values uintptr) uintptr
	g_signal_connect_data         func(object uintptr, signal string, handler, data, destroy uintptr, flags int32) uint64
	g_signal_handler_disconnect   func(object uintptr, id uint64)
	g_type_query                  func(class uintptr, query *gTypeQuery)
	g_type_register_static_simple func(parent uintptr, name string, classSize uint32, classInit uintptr, instanceSize uint32, instanceInit uintptr, flags uint32) uintptr
	g_type_check_instance_is_a    func(object, class uintptr) bool
	g_bytes_get_data              func(bytes uintptr, size *uintptr) uintptr
	g_bytes_unref                 func(bytes uintptr)

	gtk_widget_get_type           func() uintptr
	gtk_overlay_get_type          func() uintptr
	gtk_overlay_new               func() uintptr
	gtk_overlay_set_child         func(overlay, child uintptr)
	gtk_window_get_child          func(window uintptr) uintptr
	gtk_window_set_child          func(window, child uintptr)
	gtk_window_get_focus          func(window uintptr) uintptr
	gtk_widget_get_first_child    func(widget uintptr) uintptr
	gtk_widget_get_next_sibling   func(widget uintptr) uintptr
	gtk_widget_get_parent         func(widget uintptr) uintptr
	gtk_widget_set_parent         func(widget, parent uintptr)
	gtk_widget_unparent           func(widget uintptr)
	gtk_widget_insert_before      func(widget, parent, next uintptr)
	gtk_widget_insert_after       func(widget, parent, previous uintptr)
	gtk_widget_get_width          func(widget uintptr) int32
	gtk_widget_get_height         func(widget uintptr) int32
	gtk_widget_set_overflow       func(widget uintptr, overflow int32)
	gtk_widget_size_allocate      func(widget uintptr, at *gtkRectangle, baseline int32)
	gtk_widget_measure            func(widget uintptr, orientation, size int32, minimum, natural, minimumBaseline, naturalBaseline *int32)
	gtk_widget_queue_allocate     func(widget uintptr)
	gtk_widget_queue_draw         func(widget uintptr)
	gtk_widget_grab_focus         func(widget uintptr) bool
	gtk_widget_compute_point      func(widget, target uintptr, point, out *gskPoint) bool
	gtk_widget_snapshot_child     func(widget, child, snapshot uintptr)
	gtk_snapshot_push_clip        func(snapshot uintptr, rect *gskRect)
	gtk_snapshot_pop              func(snapshot uintptr)
	gdk_texture_save_to_png_bytes func(texture uintptr) uintptr
	jsc_value_is_string           func(value uintptr) bool
	jsc_value_to_string           func(value uintptr) uintptr
	jsc_value_get_context         func(value uintptr) uintptr
	jsc_value_new_string          func(context uintptr, text string) uintptr

	webkit_web_view_get_type                                               func() uintptr
	webkit_user_content_manager_new                                        func() uintptr
	webkit_user_content_manager_register_script_message_handler            func(manager uintptr, name string, world uintptr) bool
	webkit_network_session_new_ephemeral                                   func() uintptr
	webkit_web_view_load_html                                              func(view uintptr, page string, base uintptr)
	webkit_web_view_terminate_web_process                                  func(view uintptr)
	webkit_user_content_manager_register_script_message_handler_with_reply func(manager uintptr, name string, world uintptr) bool
	webkit_script_message_reply_ref                                        func(reply uintptr) uintptr
	webkit_script_message_reply_unref                                      func(reply uintptr)
	webkit_script_message_reply_return_value                               func(reply, value uintptr)
	webkit_web_view_get_snapshot                                           func(view uintptr, region, options int32, cancel, done, data uintptr)
	webkit_web_view_get_snapshot_finish                                    func(view, result, err uintptr) uintptr
	webkit_navigation_policy_decision_get_navigation_action                func(decision uintptr) uintptr
	webkit_navigation_action_get_request                                   func(action uintptr) uintptr
	webkit_uri_request_get_uri                                             func(request uintptr) string
	webkit_policy_decision_ignore                                          func(decision uintptr)
	webkit_permission_request_deny                                         func(request uintptr)
)

// loadLinuxViews finds them. A library that lacks one has no views.
var loadLinuxViews = sync.OnceValue(func() error {
	libraries := []struct {
		name      string
		functions map[string]any
	}{
		{"libgobject-2.0.so.0", map[string]any{
			"g_free": &g_free, "g_object_ref": &g_object_ref, "g_object_ref_sink": &g_object_ref_sink, "g_object_unref": &g_object_unref, "g_object_new": &g_object_new, "g_object_new_with_properties": &g_object_new_with_properties,
			"g_signal_connect_data": &g_signal_connect_data, "g_signal_handler_disconnect": &g_signal_handler_disconnect, "g_type_query": &g_type_query,
			"g_type_register_static_simple": &g_type_register_static_simple, "g_type_check_instance_is_a": &g_type_check_instance_is_a,
			"g_bytes_get_data": &g_bytes_get_data, "g_bytes_unref": &g_bytes_unref,
		}},
		{"libgtk-4.so.1", map[string]any{
			"gtk_widget_get_type": &gtk_widget_get_type, "gtk_overlay_get_type": &gtk_overlay_get_type, "gtk_overlay_new": &gtk_overlay_new, "gtk_overlay_set_child": &gtk_overlay_set_child,
			"gtk_window_get_child": &gtk_window_get_child, "gtk_window_set_child": &gtk_window_set_child, "gtk_window_get_focus": &gtk_window_get_focus,
			"gtk_widget_get_first_child": &gtk_widget_get_first_child, "gtk_widget_get_next_sibling": &gtk_widget_get_next_sibling, "gtk_widget_get_parent": &gtk_widget_get_parent,
			"gtk_widget_set_parent": &gtk_widget_set_parent, "gtk_widget_unparent": &gtk_widget_unparent, "gtk_widget_insert_before": &gtk_widget_insert_before, "gtk_widget_insert_after": &gtk_widget_insert_after,
			"gtk_widget_get_width": &gtk_widget_get_width, "gtk_widget_get_height": &gtk_widget_get_height, "gtk_widget_set_overflow": &gtk_widget_set_overflow,
			"gtk_widget_size_allocate": &gtk_widget_size_allocate, "gtk_widget_measure": &gtk_widget_measure, "gtk_widget_queue_allocate": &gtk_widget_queue_allocate, "gtk_widget_queue_draw": &gtk_widget_queue_draw,
			"gtk_widget_grab_focus": &gtk_widget_grab_focus, "gtk_widget_compute_point": &gtk_widget_compute_point, "gtk_widget_snapshot_child": &gtk_widget_snapshot_child,
			"gtk_snapshot_push_clip": &gtk_snapshot_push_clip, "gtk_snapshot_pop": &gtk_snapshot_pop, "gdk_texture_save_to_png_bytes": &gdk_texture_save_to_png_bytes,
		}},
		{"libjavascriptcoregtk-6.0.so.1", map[string]any{"jsc_value_get_context": &jsc_value_get_context, "jsc_value_new_string": &jsc_value_new_string, "jsc_value_is_string": &jsc_value_is_string, "jsc_value_to_string": &jsc_value_to_string}},
		{"libwebkitgtk-6.0.so.4", map[string]any{
			"webkit_web_view_get_type": &webkit_web_view_get_type, "webkit_user_content_manager_new": &webkit_user_content_manager_new,
			"webkit_user_content_manager_register_script_message_handler": &webkit_user_content_manager_register_script_message_handler,
			"webkit_network_session_new_ephemeral":                        &webkit_network_session_new_ephemeral, "webkit_web_view_load_html": &webkit_web_view_load_html, "webkit_web_view_terminate_web_process": &webkit_web_view_terminate_web_process,
			"webkit_user_content_manager_register_script_message_handler_with_reply": &webkit_user_content_manager_register_script_message_handler_with_reply,
			"webkit_script_message_reply_ref":                                        &webkit_script_message_reply_ref, "webkit_script_message_reply_unref": &webkit_script_message_reply_unref, "webkit_script_message_reply_return_value": &webkit_script_message_reply_return_value,
			"webkit_web_view_get_snapshot": &webkit_web_view_get_snapshot, "webkit_web_view_get_snapshot_finish": &webkit_web_view_get_snapshot_finish,
			"webkit_navigation_policy_decision_get_navigation_action": &webkit_navigation_policy_decision_get_navigation_action, "webkit_navigation_action_get_request": &webkit_navigation_action_get_request,
			"webkit_uri_request_get_uri": &webkit_uri_request_get_uri, "webkit_policy_decision_ignore": &webkit_policy_decision_ignore, "webkit_permission_request_deny": &webkit_permission_request_deny,
		}},
	}
	for _, library := range libraries {
		handle, err := purego.Dlopen(library.name, purego.RTLD_NOW|purego.RTLD_GLOBAL)
		if err != nil {
			return fmt.Errorf("loading %s: %w", library.name, err)
		}
		for name, function := range library.functions {
			address, err := purego.Dlsym(handle, name)
			if err != nil {
				return fmt.Errorf("%s has no %s", library.name, name)
			}
			purego.RegisterFunc(function, address)
		}
	}
	return nil
})

// linuxView is a pane with a web view in it. Its fields are used on the main
// thread only.
type linuxView struct {
	page, pane, view, manager uintptr
	key                       string
	hear                      func(text string)
	texts                     viewTexts
	// Where it lies in the overlay, and what is cut out of it.
	at    gtkRectangle
	holes []gskRect
	// What is connected, by object.
	signals map[uintptr][]uint64
	closed  bool
}

// linuxPanes is the open views by their pane, for GTK's calls. Used on the main
// thread only.
var linuxPanes = map[uintptr]*linuxView{}

// The pane is a widget of the app's own class, so that a view can have holes:
// they aren't drawn, and a click in one goes to what is below. A class is a
// table that GTK 4 keeps as it is: these are the places in it, on 64 bits.
const (
	widgetClassSize   = 408
	classSizeAllocate = 200
	classMeasure      = 232
	classSnapshot     = 320
	classContains     = 328
)

var paneClass = sync.OnceValues(func() (uintptr, error) {
	var query gTypeQuery
	g_type_query(gtk_widget_get_type(), &query)
	if unsafe.Sizeof(uintptr(0)) != 8 || query.classSize != widgetClassSize {
		return 0, fmt.Errorf("this GTK's widgets have another layout (%d)", query.classSize)
	}
	allocate := purego.NewCallback(func(pane uintptr, width, height, baseline int32) uintptr {
		if v := linuxPanes[pane]; v != nil {
			gtk_widget_size_allocate(v.view, &gtkRectangle{width: width, height: height}, baseline)
		}
		return 0
	})
	measure := purego.NewCallback(func(pane uintptr, orientation, size int32, minimum, natural, minimumBaseline, naturalBaseline *int32) uintptr {
		if v := linuxPanes[pane]; v != nil {
			// GTK wants it measured before it is given a size.
			gtk_widget_measure(v.view, orientation, size, minimum, natural, minimumBaseline, naturalBaseline)
		}
		*minimum, *natural = 0, 0
		return 0
	})
	contains := purego.NewCallback(func(pane uintptr, x, y float64) uintptr {
		v := linuxPanes[pane]
		if v == nil || x < 0 || y < 0 || x >= float64(gtk_widget_get_width(pane)) || y >= float64(gtk_widget_get_height(pane)) || v.inHole(float32(x), float32(y)) {
			return 0
		}
		return 1
	})
	snapshot := purego.NewCallback(func(pane, snapshot uintptr) uintptr {
		if v := linuxPanes[pane]; v != nil {
			for _, part := range partsWithout(float32(gtk_widget_get_width(pane)), float32(gtk_widget_get_height(pane)), v.holes) {
				gtk_snapshot_push_clip(snapshot, &part)
				gtk_widget_snapshot_child(pane, v.view, snapshot)
				gtk_snapshot_pop(snapshot)
			}
		}
		return 0
	})
	initialise := purego.NewCallback(func(class, _ uintptr) uintptr {
		for place, method := range map[uintptr]uintptr{classSizeAllocate: allocate, classMeasure: measure, classSnapshot: snapshot, classContains: contains} {
			*(*uintptr)(unsafe.Add(*(*unsafe.Pointer)(unsafe.Pointer(&class)), place)) = method
		}
		return 0
	})
	return g_type_register_static_simple(gtk_widget_get_type(), "MarasiPane", query.classSize, initialise, query.instanceSize, 0, 0), nil
})

func (v *linuxView) inHole(x, y float32) bool {
	return slices.ContainsFunc(v.holes, func(h gskRect) bool {
		return x >= h.x && x < h.x+h.width && y >= h.y && y < h.y+h.height
	})
}

// partsWithout is an area of width by height without its holes, as rectangles:
// rows between the holes' edges, each cut where a hole is.
func partsWithout(width, height float32, holes []gskRect) []gskRect {
	rows := []float32{0, height}
	for _, h := range holes {
		rows = append(rows, min(max(h.y, 0), height), min(max(h.y+h.height, 0), height))
	}
	slices.Sort(rows)
	rows = slices.Compact(rows)
	left := slices.SortedFunc(slices.Values(holes), func(a, b gskRect) int { return int(a.x) - int(b.x) })
	var parts []gskRect
	for i := range len(rows) - 1 {
		top, bottom, x := rows[i], rows[i+1], float32(0)
		for _, h := range left {
			if h.y >= bottom || h.y+h.height <= top {
				continue
			}
			if h.x > x {
				parts = append(parts, gskRect{x, top, min(h.x, width) - x, bottom - top})
			}
			x = max(x, h.x+h.width)
		}
		if x < width {
			parts = append(parts, gskRect{x, top, width - x, bottom - top})
		}
	}
	return parts
}

// What GTK and WebKit call, once each: purego makes only so many. `data` is
// the pane.
var linuxSignals = sync.OnceValue(func() (calls struct{ position, message, next, decide, permission, picture uintptr }) {
	calls.position = purego.NewCallback(func(_, child uintptr, at *gtkRectangle, _ uintptr) uintptr {
		v := linuxPanes[child]
		if v == nil {
			return 0
		}
		*at = v.at
		return 1
	})
	calls.message = purego.NewCallback(func(_, value, pane uintptr) uintptr {
		v := linuxPanes[pane]
		if v == nil || !jsc_value_is_string(value) {
			return 0
		}
		said := textIn(value)
		// The page puts them in order.
		go v.hear(said)
		return 0
	})
	calls.next = purego.NewCallback(func(_, value, reply, pane uintptr) uintptr {
		answer := func(texts string) {
			list := jsc_value_new_string(jsc_value_get_context(value), texts)
			webkit_script_message_reply_return_value(reply, list)
			g_object_unref(list)
		}
		v := linuxPanes[pane]
		if v == nil || !jsc_value_is_string(value) || textIn(value) != v.key {
			answer("[]")
			return 1
		}
		g_object_ref(value)
		webkit_script_message_reply_ref(reply)
		v.texts.ask(func(texts string) {
			answer(texts)
			webkit_script_message_reply_unref(reply)
			g_object_unref(value)
		})
		return 1
	})
	// Its page is loaded once, and nothing takes the view anywhere else. What a
	// frame in it loads, its policy decides.
	calls.decide = purego.NewCallback(func(_, decision uintptr, kind int32, _ uintptr) uintptr {
		if kind == webKitResponse {
			return 0
		}
		action := webkit_navigation_policy_decision_get_navigation_action(decision)
		if kind == webKitNavigation && strings.HasPrefix(webkit_uri_request_get_uri(webkit_navigation_action_get_request(action)), "about:") {
			return 0
		}
		webkit_policy_decision_ignore(decision)
		return 1
	})
	calls.permission = purego.NewCallback(func(_, request, _ uintptr) uintptr {
		webkit_permission_request_deny(request)
		return 1
	})
	calls.picture = purego.NewCallback(func(view, result, id uintptr) uintptr {
		done := linuxPictures[id]
		delete(linuxPictures, id)
		texture := webkit_web_view_get_snapshot_finish(view, result, 0)
		address := ""
		if texture != 0 {
			address = pngOf(texture)
			g_object_unref(texture)
		}
		go done(address)
		return 0
	})
	return calls
})

// linuxPictures is who waits for a picture, by number. Used on the main thread only.
var (
	linuxPictures  = map[uintptr]func(address string){}
	linuxPictureID uintptr
)

func pngOf(texture uintptr) string {
	png := gdk_texture_save_to_png_bytes(texture)
	defer g_bytes_unref(png)
	var size uintptr
	data := g_bytes_get_data(png, &size)
	return "data:image/png;base64," + base64.StdEncoding.EncodeToString(unsafe.Slice(*(**byte)(unsafe.Pointer(&data)), size))
}

// textIn is a JavaScript text's.
func textIn(value uintptr) string {
	text := jsc_value_to_string(value)
	defer g_free(text)
	return goString(text)
}

func goString(text uintptr) string {
	if text == 0 {
		return ""
	}
	start := *(**byte)(unsafe.Pointer(&text))
	length := 0
	for *(*byte)(unsafe.Add(unsafe.Pointer(start), length)) != 0 {
		length++
	}
	return string(unsafe.Slice(start, length))
}

func openNativeView(window application.Window, key, page string, hear func(text string)) (nativeView, error) {
	view := &linuxView{key: key, hear: hear, signals: map[uintptr][]uint64{}}
	err := application.InvokeSyncWithError(func() error {
		if err := loadLinuxViews(); err != nil {
			return err
		}
		if window == nil || window.NativeWindow() == nil {
			return errors.New("the window has no page")
		}
		return view.open(uintptr(window.NativeWindow()), page)
	})
	if err != nil {
		return nil, err
	}
	return view, nil
}

func (v *linuxView) open(window uintptr, page string) error {
	class, err := paneClass()
	if err != nil {
		return err
	}
	if v.page = webViewIn(window); v.page == 0 {
		return errors.New("the window has no page")
	}
	overlay := overlayOf(window)
	v.manager = webkit_user_content_manager_new()
	session := webkit_network_session_new_ephemeral()
	v.view = g_object_new(webkit_web_view_get_type(), "user-content-manager", v.manager, "network-session", session, 0)
	g_object_unref(session)
	v.pane = g_object_ref_sink(g_object_new_with_properties(class, 0, 0, 0))
	// One that starts with no size never draws.
	v.at = gtkRectangle{width: max(1, gtk_widget_get_width(v.page)), height: max(1, gtk_widget_get_height(v.page))}
	linuxPanes[v.pane] = v
	// Else a click in a hole would still reach the view.
	gtk_widget_set_overflow(v.pane, gtkOverflowHidden)

	calls := linuxSignals()
	v.connect(v.manager, "script-message-received::marasi", calls.message)
	webkit_user_content_manager_register_script_message_handler(v.manager, "marasi", 0)
	v.connect(v.manager, "script-message-with-reply-received::marasiNext", calls.next)
	webkit_user_content_manager_register_script_message_handler_with_reply(v.manager, "marasiNext", 0)
	v.connect(v.view, "decide-policy", calls.decide)
	v.connect(v.view, "permission-request", calls.permission)
	gtk_widget_set_parent(v.view, v.pane)
	// The first child is drawn first, so it is behind the page.
	gtk_widget_insert_after(v.pane, overlay, 0)
	webkit_web_view_load_html(v.view, page, 0)
	return nil
}

func (v *linuxView) connect(object uintptr, signal string, call uintptr) {
	v.signals[object] = append(v.signals[object], g_signal_connect_data(object, signal, call, v.pane, 0, 0))
}

// webViewIn is the app's web view in widget, 0 without one.
func webViewIn(widget uintptr) uintptr {
	if g_type_check_instance_is_a(widget, webkit_web_view_get_type()) {
		return widget
	}
	for child := gtk_widget_get_first_child(widget); child != 0; child = gtk_widget_get_next_sibling(child) {
		if linuxPanes[child] != nil {
			continue
		}
		if found := webViewIn(child); found != 0 {
			return found
		}
	}
	return 0
}

// overlayOf is the overlay around what window holds, made with its first
// interface.
func overlayOf(window uintptr) uintptr {
	held := gtk_window_get_child(window)
	if g_type_check_instance_is_a(held, gtk_overlay_get_type()) {
		return held
	}
	focused := gtk_window_get_focus(window)
	overlay := gtk_overlay_new()
	g_signal_connect_data(overlay, "get-child-position", linuxSignals().position, 0, 0, 0)
	g_object_ref(held)
	gtk_window_set_child(window, overlay)
	gtk_overlay_set_child(overlay, held)
	g_object_unref(held)
	if focused != 0 {
		gtk_widget_grab_focus(focused)
	}
	return overlay
}

// onMain runs do on the main thread, unless the view is closed by then.
func (v *linuxView) onMain(do func()) {
	application.InvokeAsync(func() {
		if !v.closed {
			do()
		}
	})
}

func (v *linuxView) say(text string) { v.onMain(func() { v.texts.say(text) }) }

func (v *linuxView) place(p ViewPlace) {
	v.onMain(func() {
		overlay := gtk_widget_get_parent(v.pane)
		var corner gskPoint
		if p.Page <= 0 || overlay == 0 || !gtk_widget_compute_point(v.page, overlay, &gskPoint{}, &corner) {
			return
		}
		scale := float64(gtk_widget_get_width(v.page)) / p.Page
		px := func(from float32, n float64) int32 { return int32(math.Round(float64(from) + n*scale)) }
		if p.Width > 0 && p.Height > 0 {
			left, top := px(corner.x, p.X), px(corner.y, p.Y)
			v.at = gtkRectangle{left, top, px(corner.x, p.X+p.Width) - left, px(corner.y, p.Y+p.Height) - top}
		}
		v.holes = nil
		for _, h := range p.Holes {
			v.holes = append(v.holes, gskRect{float32(h[0] * scale), float32(h[1] * scale), float32((h[2] - h[0]) * scale), float32((h[3] - h[1]) * scale)})
		}
		if p.Shown {
			gtk_widget_insert_before(v.pane, overlay, 0)
		} else if gtk_widget_get_first_child(overlay) != v.pane {
			gtk_widget_insert_after(v.pane, overlay, 0)
		}
		gtk_widget_queue_allocate(overlay)
		gtk_widget_queue_draw(overlay)
	})
}

func (v *linuxView) focus(on bool) {
	v.onMain(func() {
		if on {
			gtk_widget_grab_focus(v.view)
		} else {
			gtk_widget_grab_focus(v.page)
		}
	})
}

func (v *linuxView) picture(done func(address string)) {
	application.InvokeAsync(func() {
		if v.closed {
			done("")
			return
		}
		linuxPictureID++
		linuxPictures[linuxPictureID] = done
		webkit_web_view_get_snapshot(v.view, 0, 0, 0, linuxSignals().picture, linuxPictureID)
	})
}

func (v *linuxView) close() {
	v.onMain(func() {
		v.closed = true
		v.texts.end()
		for object, signals := range v.signals {
			for _, signal := range signals {
				g_signal_handler_disconnect(object, signal)
			}
		}
		// A stuck one wouldn't end by itself.
		webkit_web_view_terminate_web_process(v.view)
		gtk_widget_unparent(v.view)
		if gtk_widget_get_parent(v.pane) != 0 {
			gtk_widget_unparent(v.pane)
		}
		delete(linuxPanes, v.pane)
		g_object_unref(v.pane)
		g_object_unref(v.manager)
	})
}
