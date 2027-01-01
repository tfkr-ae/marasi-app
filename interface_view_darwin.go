//go:build !server

package main

import (
	"errors"
	"fmt"
	"runtime"
	"sync"
	"unsafe"

	"github.com/ebitengine/purego"
	"github.com/ebitengine/purego/objc"
	"github.com/wailsapp/wails/v3/pkg/application"
)

// An extension interface's own web view, on macOS and iOS: a second WKWebView
// beside the app's, with a configuration of its own. WebKit gives it a process
// of its own too, so nothing in it can hold up the app's page. It is a sibling
// of the app's web view, over it while it shows and behind it while it doesn't,
// since WebKit lets a hidden one sleep.
//
// WebKit is called from Go here, with purego. All of it runs on the main thread.

const interfaceViewKind = ""

const onIOS = runtime.GOOS == "ios"

type (
	cgPoint struct{ X, Y float64 }
	cgSize  struct{ Width, Height float64 }
	cgRect  struct {
		Origin cgPoint
		Size   cgSize
	}
)

func (r cgRect) contains(p cgPoint) bool {
	return p.X >= r.Origin.X && p.Y >= r.Origin.Y && p.X < r.Origin.X+r.Size.Width && p.Y < r.Origin.Y+r.Size.Height
}

// The C functions used here, under their own names.
var (
	cgPathCreateMutable          func() uintptr
	cgPathAddRect                func(path, transform uintptr, rect cgRect)
	cgPathRelease                func(path uintptr)
	classGetMethodImplementation func(class objc.Class, method objc.SEL) uintptr
	appleFunctions               = map[string]map[string]any{
		"/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics": {"CGPathCreateMutable": &cgPathCreateMutable, "CGPathAddRect": &cgPathAddRect, "CGPathRelease": &cgPathRelease},
		"/usr/lib/libobjc.A.dylib":                                       {"class_getMethodImplementation": &classGetMethodImplementation},
	}
)

// send calls a method that returns an object, or nothing that counts.
func send(to objc.ID, method string, args ...any) objc.ID {
	return to.Send(objc.RegisterName(method), args...)
}

func class(name string) objc.ID { return objc.ID(objc.GetClass(name)) }

func nsString(text string) objc.ID { return send(class("NSString"), "stringWithUTF8String:", text) }

// objects are the items of an NSArray.
func objects(array objc.ID) []objc.ID {
	items := make([]objc.ID, objc.Send[uint](array, objc.RegisterName("count")))
	for i := range items {
		items[i] = send(array, "objectAtIndex:", uint(i))
	}
	return items
}

// isA is whether object is of the class with this name.
func isA(object objc.ID, name string) bool {
	return objc.Send[bool](object, objc.RegisterName("isKindOfClass:"), class(name))
}

// appleView is a WKWebView of an interface's and its delegate. Its fields are
// used on the main thread only.
type appleView struct {
	app, view, delegate            objc.ID
	key                            string
	hear                           func(text string)
	terminated                     func()
	texts                          viewTexts
	holes                          []cgRect
	loaded, closed, disposed, over bool
}

// appleViews is the open views, by web view and by delegate, for WebKit's calls.
// Used on the main thread only.
var appleViews = map[objc.ID]*appleView{}

const (
	viewClassName     = "MarasiInterfaceView"
	delegateClassName = "MarasiInterfaceDelegate"
)

// appleClasses makes the two classes: a web view that leaves clicks in its holes
// to what is below, and a delegate.
var appleClasses = sync.OnceValue(func() error {
	for library, functions := range appleFunctions {
		handle, err := purego.Dlopen(library, purego.RTLD_NOW|purego.RTLD_GLOBAL)
		if err != nil {
			return err
		}
		for name, function := range functions {
			purego.RegisterLibFunc(function, handle, name)
		}
	}
	// WebKit's own, called by address: the class of a view that something
	// observes is one the system puts below ours, whose parent is ours.
	webKits := func(method string, function any) {
		purego.RegisterFunc(function, classGetMethodImplementation(objc.GetClass("WKWebView"), objc.RegisterName(method)))
	}
	var hitTest func(self objc.ID, cmd objc.SEL, point cgPoint) objc.ID
	var pointInside func(self objc.ID, cmd objc.SEL, point cgPoint, event objc.ID) bool
	if onIOS {
		webKits("pointInside:withEvent:", &pointInside)
	} else {
		webKits("hitTest:", &hitTest)
	}
	hit := objc.MethodDef{Cmd: objc.RegisterName("hitTest:"), Fn: func(self objc.ID, cmd objc.SEL, point cgPoint) objc.ID {
		// It comes in the parent's place.
		if v := appleViews[self]; v != nil {
			own := objc.Send[cgPoint](self, objc.RegisterName("convertPoint:fromView:"), point, send(self, "superview"))
			for _, hole := range v.holes {
				if hole.contains(own) {
					return 0
				}
			}
		}
		return hitTest(self, cmd, point)
	}}
	if onIOS {
		hit = objc.MethodDef{Cmd: objc.RegisterName("pointInside:withEvent:"), Fn: func(self objc.ID, cmd objc.SEL, point cgPoint, event objc.ID) bool {
			if v := appleViews[self]; v != nil {
				for _, hole := range v.holes {
					if hole.contains(point) {
						return false
					}
				}
			}
			return pointInside(self, cmd, point, event)
		}}
	}
	if _, err := objc.RegisterClass(viewClassName, objc.GetClass("WKWebView"), nil, nil, []objc.MethodDef{hit}); err != nil {
		return fmt.Errorf("making the interface's view: %w", err)
	}
	_, err := objc.RegisterClass(delegateClassName, objc.GetClass("NSObject"), nil, nil, []objc.MethodDef{
		{Cmd: objc.RegisterName("userContentController:didReceiveScriptMessage:"), Fn: func(self objc.ID, _ objc.SEL, _, message objc.ID) {
			v := appleViews[self]
			body := send(message, "body")
			if v == nil || !objc.Send[bool](send(message, "frameInfo"), objc.RegisterName("isMainFrame")) || !isA(body, "NSString") {
				return
			}
			said := objc.Send[string](body, objc.RegisterName("UTF8String"))
			// The page puts them in order.
			go v.hear(said)
		}},
		{Cmd: objc.RegisterName("userContentController:didReceiveScriptMessage:replyHandler:"), Fn: func(self objc.ID, _ objc.SEL, _, message, reply objc.ID) {
			v := appleViews[self]
			body := send(message, "body")
			if v == nil || !isA(body, "NSString") || objc.Send[string](body, objc.RegisterName("UTF8String")) != v.key {
				answerBlock(reply, nsString("[]"), 0)
				return
			}
			kept := send(reply, "copy")
			v.texts.ask(func(texts string) {
				answerBlock(kept, nsString(texts), 0)
				send(kept, "release")
			})
		}},
		// Its page is loaded once, and nothing takes the view anywhere else. What a
		// frame in it loads, its policy decides.
		{Cmd: objc.RegisterName("webView:decidePolicyForNavigationAction:decisionHandler:"), Fn: func(self objc.ID, _ objc.SEL, _, action, decide objc.ID) {
			const cancel, allow = 0, 1
			policy := objc.ID(allow)
			target := send(action, "targetFrame")
			if target == 0 || objc.Send[bool](target, objc.RegisterName("isMainFrame")) {
				v := appleViews[self]
				if v == nil || v.loaded {
					policy = cancel
				} else {
					v.loaded = true
				}
			}
			answerBlock(decide, policy)
		}},
		{Cmd: objc.RegisterName("webView:requestMediaCapturePermissionForOrigin:initiatedByFrame:type:decisionHandler:"), Fn: func(_ objc.ID, _ objc.SEL, _, _, _ objc.ID, _ int, decide objc.ID) {
			const deny = 2
			answerBlock(decide, deny)
		}},
		// When iOS (commonly after backgrounding) or macOS terminates the
		// WebContent process, detach the dead blank view immediately and notify
		// the page so it can recover.
		{Cmd: objc.RegisterName("webViewWebContentProcessDidTerminate:"), Fn: func(self objc.ID, _ objc.SEL, _ objc.ID) {
			v := appleViews[self]
			if v == nil || v.closed {
				return
			}
			v.closed = true
			send(v.view, "removeFromSuperview")
			application.InvokeAsync(v.dispose)
			if v.terminated != nil {
				go v.terminated()
			}
		}},
	})
	if err != nil {
		return fmt.Errorf("making the interface's delegate: %w", err)
	}
	return nil
})

// appleBlock is how a block starts, by Clang's block ABI.
type appleBlock struct {
	class           uintptr
	flags, reserved int32
	invoke          uintptr
}

// answerBlock calls a block of WebKit's with what it takes.
func answerBlock(block objc.ID, answer ...objc.ID) {
	function := (*(**appleBlock)(unsafe.Pointer(&block))).invoke
	args := []uintptr{uintptr(block)}
	for _, each := range answer {
		args = append(args, uintptr(each))
	}
	purego.SyscallN(function, args...)
}

func openNativeView(window application.Window, key, page string, hear func(text string), terminated func()) (nativeView, error) {
	v := &appleView{key: key, hear: hear, terminated: terminated}
	err := application.InvokeSyncWithError(func() error {
		if err := appleClasses(); err != nil {
			return err
		}
		if v.app = appWebView(window); v.app == 0 {
			return errors.New("the window has no page")
		}
		v.open(page)
		return nil
	})
	if err != nil {
		return nil, err
	}
	return v, nil
}

// appWebView is the app's own web view. An iOS app has one window, which Wails
// doesn't give.
func appWebView(window application.Window) objc.ID {
	if !onIOS {
		if window == nil || window.NativeWindow() == nil {
			return 0
		}
		return webViewIn(send(objc.ID(window.NativeWindow()), "contentView"))
	}
	for _, scene := range objects(send(send(send(class("UIApplication"), "sharedApplication"), "connectedScenes"), "allObjects")) {
		if !isA(scene, "UIWindowScene") {
			continue
		}
		for _, each := range objects(send(scene, "windows")) {
			if found := webViewIn(each); found != 0 {
				return found
			}
		}
	}
	return 0
}

func webViewIn(view objc.ID) objc.ID {
	if isA(view, "WKWebView") && !isA(view, viewClassName) {
		return view
	}
	for _, child := range objects(send(view, "subviews")) {
		if found := webViewIn(child); found != 0 {
			return found
		}
	}
	return 0
}

func (v *appleView) open(page string) {
	configuration := send(class("WKWebViewConfiguration"), "new")
	send(configuration, "setWebsiteDataStore:", send(class("WKWebsiteDataStore"), "nonPersistentDataStore"))
	v.delegate = send(class(delegateClassName), "new")
	appleViews[v.delegate] = v
	scripts := send(configuration, "userContentController")
	send(scripts, "addScriptMessageHandler:name:", v.delegate, nsString("marasi"))
	send(scripts, "addScriptMessageHandlerWithReply:contentWorld:name:", v.delegate, send(class("WKContentWorld"), "pageWorld"), nsString("marasiNext"))
	if onIOS {
		send(configuration, "setAllowsInlineMediaPlayback:", true)
	}
	v.view = send(send(class(viewClassName), "alloc"), "initWithFrame:configuration:", objc.Send[cgRect](v.app, objc.RegisterName("bounds")), configuration)
	send(configuration, "release")
	appleViews[v.view] = v
	send(v.view, "setNavigationDelegate:", v.delegate)
	send(v.view, "setUIDelegate:", v.delegate)
	if onIOS {
		// The app keeps it clear of the bars and the keyboard.
		const never = 2
		scroll := send(v.view, "scrollView")
		send(scroll, "setContentInsetAdjustmentBehavior:", never)
		send(scroll, "setScrollEnabled:", false)
		// A long press on a link would load its page in a preview, which sends
		// the address, and what it carries, without the click that opens it.
		send(v.view, "setAllowsLinkPreview:", false)
	} else {
		send(v.view, "setWantsLayer:", true)
	}
	seeThroughApp(v.app)
	// Behind the others, one of which may show through the page.
	if parent := send(v.app, "superview"); onIOS {
		send(parent, "insertSubview:atIndex:", v.view, 0)
	} else {
		send(parent, "addSubview:positioned:relativeTo:", v.view, -1, objc.ID(0))
	}
	send(v.view, "loadHTMLString:baseURL:", nsString(page), objc.ID(0))
}

// seeThroughApp has the app's web view draw no background of its own, so that
// what is behind it shows where its page has none.
func seeThroughApp(app objc.ID) {
	if onIOS {
		clear := send(class("UIColor"), "clearColor")
		send(app, "setOpaque:", false)
		send(app, "setBackgroundColor:", clear)
		send(send(app, "scrollView"), "setBackgroundColor:", clear)
		return
	}
	// macOS has no public way. Where this one is gone, an interface is blank
	// while something covers it.
	const private = "_setDrawsBackground:"
	if objc.Send[bool](app, objc.RegisterName("respondsToSelector:"), objc.RegisterName(private)) {
		send(app, private, false)
	}
}

// stack puts the view over the app's, or right behind it.
func (v *appleView) stack(over bool) {
	if over == v.over {
		return
	}
	v.over = over
	parent := send(v.app, "superview")
	switch {
	case onIOS && over:
		send(parent, "insertSubview:aboveSubview:", v.view, v.app)
	case onIOS:
		send(parent, "insertSubview:belowSubview:", v.view, v.app)
	case over:
		send(parent, "addSubview:positioned:relativeTo:", v.view, 1, v.app)
	default:
		send(parent, "addSubview:positioned:relativeTo:", v.view, -1, v.app)
	}
}

// onMain runs do on the main thread, unless the view is closed by then.
func (v *appleView) onMain(do func()) {
	application.InvokeAsync(func() {
		if v.closed {
			return
		}
		pool := send(class("NSAutoreleasePool"), "new")
		defer send(pool, "drain")
		do()
	})
}

func (v *appleView) say(text string) { v.onMain(func() { v.texts.say(text) }) }

func (v *appleView) place(p ViewPlace) {
	v.onMain(func() {
		parent := send(v.app, "superview")
		if parent == 0 || p.Page <= 0 {
			return
		}
		appWidth := objc.Send[cgRect](v.app, objc.RegisterName("bounds")).Size.Width
		if appWidth <= 0 {
			return
		}
		scale := appWidth / p.Page
		rect := func(left, top, width, height float64) cgRect {
			return cgRect{cgPoint{left * scale, top * scale}, cgSize{width * scale, height * scale}}
		}
		if p.Width > 0 && p.Height > 0 {
			send(v.view, "setFrame:", objc.Send[cgRect](parent, objc.RegisterName("convertRect:fromView:"), rect(p.X, p.Y, p.Width, p.Height), v.app))
		}
		v.holes = nil
		for _, h := range p.Holes {
			v.holes = append(v.holes, rect(h[0], h[1], h[2]-h[0], h[3]-h[1]))
		}
		v.cut()
		v.stack(p.Shown)
	})
}

// cut leaves the holes out of what is drawn.
func (v *appleView) cut() {
	layer := send(v.view, "layer")
	if len(v.holes) == 0 {
		send(layer, "setMask:", objc.ID(0))
		return
	}
	path := cgPathCreateMutable()
	defer cgPathRelease(path)
	cgPathAddRect(path, 0, objc.Send[cgRect](v.view, objc.RegisterName("bounds")))
	for _, hole := range v.holes {
		cgPathAddRect(path, 0, hole)
	}
	mask := send(class("CAShapeLayer"), "layer")
	send(mask, "setPath:", path)
	send(mask, "setFillRule:", nsString("even-odd"))
	send(layer, "setMask:", mask)
}

func (v *appleView) focus(on bool) {
	v.onMain(func() {
		switch {
		case !onIOS && on:
			send(send(v.view, "window"), "makeFirstResponder:", v.view)
		case !onIOS:
			send(send(v.view, "window"), "makeFirstResponder:", v.app)
		case on:
			send(v.view, "becomeFirstResponder")
		default:
			send(v.view, "endEditing:", true)
		}
	})
}

func (v *appleView) close() {
	application.InvokeAsync(func() {
		v.closed = true
		v.dispose()
	})
}

func (v *appleView) dispose() {
	if v.disposed {
		return
	}
	v.disposed = true
	pool := send(class("NSAutoreleasePool"), "new")
	defer send(pool, "drain")
	send(v.view, "setNavigationDelegate:", objc.ID(0))
	send(v.view, "setUIDelegate:", objc.ID(0))
	send(send(send(v.view, "configuration"), "userContentController"), "removeAllScriptMessageHandlers")
	v.texts.end()
	send(v.view, "removeFromSuperview")
	delete(appleViews, v.view)
	delete(appleViews, v.delegate)
	send(v.view, "release")
	send(v.delegate, "release")
}
