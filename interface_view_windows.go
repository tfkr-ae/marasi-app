//go:build !server

package main

import (
	"errors"
	"fmt"
	"log"
	"math"
	"os"
	"path/filepath"
	"runtime"
	"sync"
	"syscall"
	"time"
	"unsafe"

	"github.com/wailsapp/go-webview2/webviewloader"
	"github.com/wailsapp/wails/v3/pkg/application"
	"golang.org/x/sys/windows"
)

// An extension interface's own web view, on Windows: a second WebView2 in a
// child window over the app's. Interfaces share a browser of their own, with
// its own profile folder, so nothing in one can hold up the app's page or
// change its settings. While a view doesn't show, its window is behind that
// page's, since WebView2 lets a hidden one sleep.
//
// WebView2 is called over COM here. go-webview2, Wails' own binding, finds and
// starts it. The rest of that either ends the app on an error or doesn't start.

const interfaceViewKind = ""

// viewOpening is how long WebView2 may take to open a view.
const viewOpening = 30 * time.Second

// com is a COM object, whose methods are the table M.
type com[M any] struct{ methods *M }

// call calls one of o's methods, with o first as each wants.
func (o *com[M]) call(method uintptr, args ...uintptr) error {
	all := append([]uintptr{uintptr(unsafe.Pointer(o))}, args...)
	if hr, _, _ := syscall.SyscallN(method, all...); int32(hr) < 0 {
		return syscall.Errno(hr)
	}
	return nil
}

// The tables, each method in its place in WebView2.idl, as far as the last one
// used here. An interface that is out never changes: new methods get a new one.
type (
	unknownMethods struct{ queryInterface, addRef, release uintptr }

	environmentMethods struct {
		unknownMethods
		createController uintptr
	}
	controllerMethods struct {
		unknownMethods
		getIsVisible, putIsVisible, getBounds, putBounds           uintptr
		getZoomFactor, putZoomFactor                               uintptr
		addZoomFactorChanged, removeZoomFactorChanged              uintptr
		setBoundsAndZoomFactor, moveFocus                          uintptr
		addMoveFocusRequested, removeMoveFocusRequested            uintptr
		addGotFocus, removeGotFocus, addLostFocus, removeLostFocus uintptr
		addAcceleratorKeyPressed, removeAcceleratorKeyPressed      uintptr
		getParentWindow, putParentWindow                           uintptr
		notifyParentWindowPositionChanged, closeView, getWebView   uintptr
	}
	webViewMethods struct {
		unknownMethods
		getSettings, getSource, navigate, navigateToString             uintptr
		addNavigationStarting, removeNavigationStarting                uintptr
		addContentLoading, removeContentLoading                        uintptr
		addSourceChanged, removeSourceChanged                          uintptr
		addHistoryChanged, removeHistoryChanged                        uintptr
		addNavigationCompleted, removeNavigationCompleted              uintptr
		addFrameNavigationStarting, removeFrameNavigationStarting      uintptr
		addFrameNavigationCompleted, removeFrameNavigationCompleted    uintptr
		addScriptDialogOpening, removeScriptDialogOpening              uintptr
		addPermissionRequested, removePermissionRequested              uintptr
		addProcessFailed, removeProcessFailed                          uintptr
		addScriptToExecute, removeScriptToExecute, executeScript       uintptr
		capturePreview, reload, postMessageAsJSON, postMessageAsString uintptr
		addMessageReceived, removeMessageReceived                      uintptr
		callDevToolsProtocolMethod, getBrowserProcessID                uintptr
		getCanGoBack, getCanGoForward, goBack, goForward               uintptr
		getDevToolsProtocolEventReceiver, stop, addNewWindowRequested  uintptr
	}
	messageMethods struct {
		unknownMethods
		getSource, getMessageAsJSON, tryGetMessageAsString uintptr
	}
	permissionMethods struct {
		unknownMethods
		getURI, getKind, getIsUserInitiated, getState, putState uintptr
	}
	newWindowMethods struct {
		unknownMethods
		getURI, putNewWindow, getNewWindow, putHandled uintptr
	}
	navigationMethods struct {
		unknownMethods
		getURI, getIsUserInitiated, getIsRedirected, getRequestHeaders, getCancel, putCancel uintptr
	}
	processFailedMethods struct {
		unknownMethods
		getProcessFailedKind uintptr
	}
)

const (
	permissionDeny    = 2
	focusProgrammatic = 0

	processFailedBrowserExited     = 0 // COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED
	processFailedRenderExited      = 1 // COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED
	processFailedFrameRenderExited = 3 // COREWEBVIEW2_PROCESS_FAILED_KIND_FRAME_RENDER_PROCESS_EXITED
)

func ptr[T any](p *T) uintptr { return uintptr(unsafe.Pointer(p)) }

// comHandler is an event handler. WebView2 calls it on the main thread, with an
// error's code or the sender, and the result or the event. Whoever hands it out
// keeps it: Go's collector doesn't see that WebView2 has it.
type comHandler struct {
	methods *handlerMethods
	id      windows.GUID
	handle  func(code uintptr, given unsafe.Pointer)
}

type handlerMethods struct {
	unknownMethods
	invoke uintptr
}

// The handlers' interfaces, from WebView2.idl.
var (
	unknownID              = windows.GUID{Data4: [8]byte{0xC0, 0, 0, 0, 0, 0, 0, 0x46}}
	controllerHandlerID    = windows.GUID{Data1: 0x6C4819F3, Data2: 0xC9B7, Data3: 0x4260, Data4: [8]byte{0x81, 0x27, 0xC9, 0xF5, 0xBD, 0xE7, 0xF6, 0x8C}}
	messageHandlerID       = windows.GUID{Data1: 0x57213F19, Data2: 0x00E6, Data3: 0x49FA, Data4: [8]byte{0x8E, 0x07, 0x89, 0x8E, 0xA0, 0x1E, 0xCB, 0xD2}}
	permissionHandlerID    = windows.GUID{Data1: 0x15E1C6A3, Data2: 0xC72A, Data3: 0x4DF3, Data4: [8]byte{0x91, 0xD7, 0xD0, 0x97, 0xFB, 0xEC, 0x6B, 0xFD}}
	newWindowHandlerID     = windows.GUID{Data1: 0xD4C185FE, Data2: 0xC81C, Data3: 0x4989, Data4: [8]byte{0x97, 0xAF, 0x2D, 0x3F, 0xA7, 0xAB, 0x56, 0x51}}
	navigationHandlerID    = windows.GUID{Data1: 0x9ADBE429, Data2: 0xF36D, Data3: 0x432B, Data4: [8]byte{0x9D, 0xDC, 0xF8, 0x88, 0x1F, 0xBD, 0x76, 0xE3}}
	processFailedHandlerID = windows.GUID{Data1: 0x79E0AEA4, Data2: 0x990B, Data3: 0x42D9, Data4: [8]byte{0xAA, 0x1D, 0x0F, 0xCC, 0x2E, 0x5B, 0xC7, 0xF1}}
)

// Windows lets an app make only so many callbacks, so all handlers share these.
var sharedHandlerMethods = sync.OnceValue(func() *handlerMethods {
	one := windows.NewCallback(func(uintptr) uintptr { return 1 })
	return &handlerMethods{
		unknownMethods: unknownMethods{
			queryInterface: windows.NewCallback(func(this *comHandler, id *windows.GUID, given **comHandler) uintptr {
				if *id != unknownID && *id != this.id {
					const noInterface = 0x80004002
					*given = nil
					return noInterface
				}
				*given = this
				return 0
			}),
			// Whoever made it keeps it, so nobody counts.
			addRef: one, release: one,
		},
		invoke: windows.NewCallback(func(this *comHandler, code uintptr, given unsafe.Pointer) uintptr {
			this.handle(code, given)
			return 0
		}),
	}
})

// The browser of all interfaces. Used on the main thread only.
var interfaceBrowser struct {
	environment *com[environmentMethods]
	waiting     []func(*com[environmentMethods], error)
}

type environmentReady struct{}

func (environmentReady) EnvironmentCompleted(code webviewloader.HRESULT, made *webviewloader.ICoreWebView2Environment) webviewloader.HRESULT {
	var err error
	environment := (*com[environmentMethods])(unsafe.Pointer(made))
	if code < 0 || made == nil {
		environment, err = nil, fmt.Errorf("starting WebView2: %w", syscall.Errno(uint32(code)))
	} else {
		environment.call(environment.methods.addRef)
	}
	interfaceBrowser.environment = environment
	waiting := interfaceBrowser.waiting
	interfaceBrowser.waiting = nil
	for _, tell := range waiting {
		tell(environment, err)
	}
	return 0
}

// withInterfaceBrowser gives use the browser, which it starts if need be.
func withInterfaceBrowser(use func(*com[environmentMethods], error)) {
	if interfaceBrowser.environment != nil {
		use(interfaceBrowser.environment, nil)
		return
	}
	interfaceBrowser.waiting = append(interfaceBrowser.waiting, use)
	if len(interfaceBrowser.waiting) > 1 {
		return
	}
	exe, err := os.Executable()
	if err == nil {
		folder := filepath.Join(os.Getenv("AppData"), filepath.Base(exe), "Interfaces")
		err = webviewloader.CreateCoreWebView2EnvironmentWithOptions(environmentReady{}, webviewloader.WithUserDataFolder(folder))
	}
	if err != nil {
		interfaceBrowser.waiting = nil
		use(nil, fmt.Errorf("starting WebView2: %w", err))
	}
}

var (
	user32 = windows.NewLazySystemDLL("user32.dll")
	gdi32  = windows.NewLazySystemDLL("gdi32.dll")

	defWindowProc   = user32.NewProc("DefWindowProcW")
	registerClassEx = user32.NewProc("RegisterClassExW")
	createWindowEx  = user32.NewProc("CreateWindowExW")
	destroyWindow   = user32.NewProc("DestroyWindow")
	setFocus        = user32.NewProc("SetFocus")
	setWindowPos    = user32.NewProc("SetWindowPos")
	showWindow      = user32.NewProc("ShowWindow")
	setWindowRgn    = user32.NewProc("SetWindowRgn")
	getWindow       = user32.NewProc("GetWindow")
	getClientRect   = user32.NewProc("GetClientRect")
	createRectRgn   = gdi32.NewProc("CreateRectRgn")
	combineRgn      = gdi32.NewProc("CombineRgn")
	deleteObject    = gdi32.NewProc("DeleteObject")
)

const viewClass = "MarasiInterfaceView"

type windowClassEx struct {
	size, style                        uint32
	proc                               uintptr
	classExtra, windowExtra            int32
	instance, icon, cursor, background uintptr
	menuName, className                *uint16
	smallIcon                          uintptr
}

var registerViewClass = sync.OnceValue(func() error {
	name, err := windows.UTF16PtrFromString(viewClass)
	if err != nil {
		return err
	}
	class := windowClassEx{proc: windows.NewCallback(func(window, message, wide, long uintptr) uintptr {
		result, _, _ := defWindowProc.Call(window, message, wide, long)
		return result
	}), className: name}
	class.size = uint32(unsafe.Sizeof(class))
	if atom, _, err := registerClassEx.Call(ptr(&class)); atom == 0 {
		return fmt.Errorf("registering the interface's window: %w", err)
	}
	return nil
})

// windowsView is an interface's window and the web view in it. Its fields are
// used on the main thread only.
type windowsView struct {
	app            application.Window
	parent, window uintptr
	controller     *com[controllerMethods]
	webView        *com[webViewMethods]
	hear           func(text string)
	terminated     func()
	loaded, closed bool
	over           bool
	opened         func(error)
	// WebView2 keeps these, where Go's collector doesn't look.
	handlers []*comHandler
}

// viewsKept holds the open views, for the same reason. Used on the main thread only.
var viewsKept = map[*windowsView]bool{}

func openNativeView(window application.Window, _, page string, hear func(text string), terminated func()) (nativeView, error) {
	if window == nil || window.NativeWindow() == nil {
		return nil, errors.New("the window has no page")
	}
	// The app's page then shows what is behind it, where it has no background.
	window.SetBackgroundColour(seeThroughColour)
	done := make(chan error, 1)
	view := &windowsView{app: window, parent: uintptr(window.NativeWindow()), hear: hear, terminated: terminated}
	view.opened = func(err error) {
		view.opened = func(error) {}
		if err != nil {
			view.end()
		}
		done <- err
	}
	application.InvokeAsync(func() {
		viewsKept[view] = true
		if err := view.makeWindow(); err != nil {
			view.opened(err)
			return
		}
		withInterfaceBrowser(func(environment *com[environmentMethods], err error) {
			if err == nil && view.closed {
				err = errNoView
			}
			if err == nil {
				ready := handler(view, controllerHandlerID, func(code uintptr, controller *com[controllerMethods]) { view.ready(code, controller, page) })
				err = environment.call(environment.methods.createController, view.window, ready)
			}
			if err != nil {
				view.opened(err)
			}
		})
	})
	select {
	case err := <-done:
		if err != nil {
			return nil, err
		}
		return view, nil
	case <-time.After(viewOpening):
		view.close()
		return nil, errors.New("WebView2 didn't answer")
	}
}

func (v *windowsView) makeWindow() error {
	if err := registerViewClass(); err != nil {
		return err
	}
	name, err := windows.UTF16PtrFromString(viewClass)
	if err != nil {
		return err
	}
	// Not WS_CLIPSIBLINGS: with it, Windows doesn't draw what the page lies over,
	// see-through or not.
	const child, visible, clipChildren = 0x40000000, 0x10000000, 0x02000000
	width, height := v.pageSize()
	window, _, err := createWindowEx.Call(0, ptr(name), 0, child|visible|clipChildren, 0, 0, uintptr(width), uintptr(height), v.parent, 0, 0, 0)
	if window == 0 {
		return fmt.Errorf("making the interface's window: %w", err)
	}
	v.window = window
	// Behind the others, one of which may show through the page.
	v.putAfter(windowBottom)
	return nil
}

func (v *windowsView) pageSize() (width, height int32) {
	var client windows.Rect
	getClientRect.Call(v.parent, ptr(&client))
	return max(1, client.Right), max(1, client.Bottom)
}

// stack puts the window over the app's page, or right behind it.
func (v *windowsView) stack(over bool) {
	if over == v.over {
		return
	}
	v.over = over
	if over {
		v.putAfter(windowTop)
	} else if page := v.pageWindow(); page != 0 {
		v.putAfter(page)
	} else {
		v.putAfter(windowBottom)
	}
}

const (
	windowTop    = 0
	windowBottom = 1
)

func (v *windowsView) putAfter(window uintptr) {
	const noSize, noMove, noActivate = 0x1, 0x2, 0x10
	setWindowPos.Call(v.window, window, 0, 0, 0, 0, noSize|noMove|noActivate)
}

// pageWindow is the window of the app's page: the first that isn't a view's.
func (v *windowsView) pageWindow() uintptr {
	const next, child = 2, 5
	for window, _, _ := getWindow.Call(v.parent, child); window != 0; window, _, _ = getWindow.Call(window, next) {
		if !isViewWindow(window) {
			return window
		}
	}
	return 0
}

func isViewWindow(window uintptr) bool {
	for view := range viewsKept {
		if view.window == window {
			return true
		}
	}
	return false
}

// handler makes a handler of the interface id for what has the methods M. It
// lasts as long as v.
func handler[M any](v *windowsView, id windows.GUID, handle func(code uintptr, given *com[M])) uintptr {
	made := &comHandler{methods: sharedHandlerMethods(), id: id, handle: func(code uintptr, given unsafe.Pointer) { handle(code, (*com[M])(given)) }}
	v.handlers = append(v.handlers, made)
	return ptr(made)
}

func (v *windowsView) ready(code uintptr, controller *com[controllerMethods], page string) {
	if int32(code) < 0 || controller == nil {
		v.opened(fmt.Errorf("making the interface's view: %w", syscall.Errno(uint32(code))))
		return
	}
	controller.call(controller.methods.addRef)
	v.controller = controller
	if v.closed {
		v.end()
		return
	}
	v.opened(v.start(page))
}

// start sets the view up and loads page.
func (v *windowsView) start(page string) error {
	if err := v.controller.call(v.controller.methods.getWebView, ptr(&v.webView)); err != nil {
		return err
	}
	width, height := v.pageSize()
	if err := v.setBounds(width, height); err != nil {
		return err
	}
	text, err := windows.UTF16PtrFromString(page)
	if err != nil {
		return err
	}
	var token int64
	view := v.webView.methods
	return errors.Join(
		v.webView.call(view.addMessageReceived, handler(v, messageHandlerID, func(_ uintptr, event *com[messageMethods]) { v.message(event) }), ptr(&token)),
		v.webView.call(view.addPermissionRequested, handler(v, permissionHandlerID, func(_ uintptr, event *com[permissionMethods]) { event.call(event.methods.putState, permissionDeny) }), ptr(&token)),
		v.webView.call(view.addNewWindowRequested, handler(v, newWindowHandlerID, func(_ uintptr, event *com[newWindowMethods]) { event.call(event.methods.putHandled, 1) }), ptr(&token)),
		// Its page loads once, and nothing takes the view anywhere else.
		v.webView.call(view.addNavigationStarting, handler(v, navigationHandlerID, func(_ uintptr, event *com[navigationMethods]) {
			if v.loaded {
				event.call(event.methods.putCancel, 1)
			}
			v.loaded = true
		}), ptr(&token)),
		v.webView.call(view.addProcessFailed, handler(v, processFailedHandlerID, func(_ uintptr, event *com[processFailedMethods]) {
			v.processFailed(event)
		}), ptr(&token)),
		v.webView.call(view.navigateToString, ptr(text)),
	)
}

// setBounds has the web view fill its window. A RECT goes by value, which each
// processor does its own way.
func (v *windowsView) setBounds(width, height int32) error {
	bounds := windows.Rect{Right: width, Bottom: height}
	if runtime.GOARCH == "arm64" {
		words := (*[2]uintptr)(unsafe.Pointer(&bounds))
		return v.controller.call(v.controller.methods.putBounds, words[0], words[1])
	}
	return v.controller.call(v.controller.methods.putBounds, ptr(&bounds))
}

func (v *windowsView) message(event *com[messageMethods]) {
	var text *uint16
	if event.call(event.methods.tryGetMessageAsString, ptr(&text)) != nil || v.closed {
		return
	}
	said := windows.UTF16PtrToString(text)
	windows.CoTaskMemFree(unsafe.Pointer(text))
	// The page puts them in order.
	go v.hear(said)
}

func (v *windowsView) processFailed(event *com[processFailedMethods]) {
	if v.closed {
		return
	}
	var kind uint32
	if event.call(event.methods.getProcessFailedKind, ptr(&kind)) != nil {
		return
	}
	switch kind {
	case processFailedBrowserExited:
		if interfaceBrowser.environment != nil {
			interfaceBrowser.environment.call(interfaceBrowser.environment.methods.release)
			interfaceBrowser.environment = nil
		}
	case processFailedRenderExited, processFailedFrameRenderExited:
	default:
		return
	}
	v.closed = true
	// Hide the dead window right away so it never paints blank over the app,
	// and defer COM teardown until after WebView2's ProcessFailed returns.
	if v.window != 0 {
		v.putAfter(windowBottom)
		showWindow.Call(v.window, 0)
	}
	application.InvokeAsync(v.end)
	if v.terminated != nil {
		go v.terminated()
	}
}

// onMain runs do on the main thread, unless the view is closed by then.
func (v *windowsView) onMain(what string, do func() error) {
	application.InvokeAsync(func() {
		if v.closed || v.webView == nil {
			return
		}
		if err := do(); err != nil {
			log.Printf("[!] an interface's view, %s: %v", what, err)
		}
	})
}

func (v *windowsView) say(text string) {
	v.onMain("telling it", func() error {
		said, err := windows.UTF16PtrFromString(text)
		if err != nil {
			return err
		}
		return v.webView.call(v.webView.methods.postMessageAsString, ptr(said))
	})
}

func (v *windowsView) place(p ViewPlace) {
	v.onMain("placing it", func() error {
		width, _ := v.pageSize()
		if p.Page <= 0 {
			return nil
		}
		scale := float64(width) / p.Page
		px := func(n float64) int32 { return int32(math.Round(n * scale)) }
		if p.Width > 0 && p.Height > 0 {
			const noZOrder, noActivate = 0x4, 0x10
			left, top := px(p.X), px(p.Y)
			width, height := px(p.X+p.Width)-left, px(p.Y+p.Height)-top
			setWindowPos.Call(v.window, 0, uintptr(left), uintptr(top), uintptr(width), uintptr(height), noZOrder|noActivate)
			if err := v.setBounds(width, height); err != nil {
				return err
			}
			v.cut(width, height, p.Holes, px)
		}
		v.stack(p.Shown)
		return nil
	})
}

// cut takes holes out of the window, which Windows then neither draws nor
// gives clicks.
func (v *windowsView) cut(width, height int32, holes [][4]float64, px func(float64) int32) {
	if len(holes) == 0 {
		setWindowRgn.Call(v.window, 0, 1)
		return
	}
	const difference = 4
	region, _, _ := createRectRgn.Call(0, 0, uintptr(width), uintptr(height))
	for _, hole := range holes {
		out, _, _ := createRectRgn.Call(uintptr(px(hole[0])), uintptr(px(hole[1])), uintptr(px(hole[2])), uintptr(px(hole[3])))
		combineRgn.Call(region, region, out, difference)
		deleteObject.Call(out)
	}
	// The window owns it from here.
	setWindowRgn.Call(v.window, region, 1)
}

func (v *windowsView) focus(on bool) {
	v.onMain("focusing it", func() error {
		if !on {
			// To the window first: a web view that believes it has the keyboard
			// already takes nothing.
			setFocus.Call(v.parent)
			v.app.Focus()
			return nil
		}
		return v.controller.call(v.controller.methods.moveFocus, focusProgrammatic)
	})
}

func (v *windowsView) close() { application.InvokeAsync(v.end) }

// end closes the view, on the main thread. One still opening is closed as it
// is ready.
func (v *windowsView) end() {
	v.closed = true
	if v.controller != nil {
		v.controller.call(v.controller.methods.closeView)
		v.controller.call(v.controller.methods.release)
		v.controller, v.webView = nil, nil
	}
	if v.window != 0 {
		destroyWindow.Call(v.window)
		v.window = 0
	}
	delete(viewsKept, v)
}
