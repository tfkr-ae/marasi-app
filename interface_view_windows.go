//go:build !server

package main

import (
	"encoding/base64"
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
// WebView2 is called over COM here, by the places of its methods in their
// tables, which Microsoft never changes. go-webview2, Wails' own binding, finds
// and starts it. The rest of that either ends the app on an error or doesn't
// start.

const interfaceViewKind = ""

// viewOpening is how long WebView2 may take to open a view.
const viewOpening = 30 * time.Second

// comObject is any COM object: a pointer to its table of methods.
type comObject struct{ methods *[1 << 10]uintptr }

func (o *comObject) call(method int, args ...uintptr) error {
	all := append([]uintptr{uintptr(unsafe.Pointer(o))}, args...)
	if hr, _, _ := syscall.SyscallN(o.methods[method], all...); int32(hr) < 0 {
		return syscall.Errno(hr)
	}
	return nil
}

// Places in the interfaces' tables, after IUnknown's three.
const (
	comAddRef  = 1
	comRelease = 2

	environmentCreateController = 3

	controllerPutBounds  = 6
	controllerMoveFocus  = 12
	controllerClose      = 24
	controllerGetWebView = 25

	webViewNavigateToString = 6
	webViewAddNavigation    = 7
	webViewAddPermission    = 23
	webViewCapturePreview   = 30
	webViewPostText         = 33
	webViewAddMessage       = 34
	webViewAddNewWindow     = 44

	messageAsString     = 5
	permissionPutState  = 7
	newWindowPutHandled = 6
	navigationPutCancel = 8
)

const (
	permissionDeny    = 2
	focusProgrammatic = 0
	pictureJPEG       = 1
)

func ptr[T any](p *T) uintptr { return uintptr(unsafe.Pointer(p)) }

// comHandler is an event handler. WebView2 calls it on the main thread, with an
// error's code or the sender, and the result or the event. Whoever hands it out
// keeps it: Go's collector doesn't see that WebView2 has it.
type comHandler struct {
	methods *[4]uintptr
	handle  func(code uintptr, given *comObject)
}

// Windows lets an app make only so many callbacks, so all handlers share these.
var handlerMethods = sync.OnceValue(func() *[4]uintptr {
	return &[4]uintptr{
		windows.NewCallback(func(this, _ uintptr, given *uintptr) uintptr { *given = this; return 0 }),
		windows.NewCallback(func(uintptr) uintptr { return 1 }),
		windows.NewCallback(func(uintptr) uintptr { return 1 }),
		windows.NewCallback(func(this *comHandler, code uintptr, given *comObject) uintptr {
			this.handle(code, given)
			return 0
		}),
	}
})

func newHandler(handle func(code uintptr, given *comObject)) *comHandler {
	return &comHandler{methods: handlerMethods(), handle: handle}
}

// The browser of all interfaces. Used on the main thread only.
var interfaceBrowser struct {
	environment *comObject
	waiting     []func(*comObject, error)
}

type environmentReady struct{}

func (environmentReady) EnvironmentCompleted(code webviewloader.HRESULT, made *webviewloader.ICoreWebView2Environment) webviewloader.HRESULT {
	var err error
	environment := (*comObject)(unsafe.Pointer(made))
	if code < 0 || made == nil {
		environment, err = nil, fmt.Errorf("starting WebView2: %w", syscall.Errno(uint32(code)))
	} else {
		environment.call(comAddRef)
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
func withInterfaceBrowser(use func(*comObject, error)) {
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
	ole32  = windows.NewLazySystemDLL("ole32.dll")
	kernel = windows.NewLazySystemDLL("kernel32.dll")

	defWindowProc         = user32.NewProc("DefWindowProcW")
	registerClassEx       = user32.NewProc("RegisterClassExW")
	createWindowEx        = user32.NewProc("CreateWindowExW")
	destroyWindow         = user32.NewProc("DestroyWindow")
	setFocus              = user32.NewProc("SetFocus")
	setWindowPos          = user32.NewProc("SetWindowPos")
	setWindowRgn          = user32.NewProc("SetWindowRgn")
	getClientRect         = user32.NewProc("GetClientRect")
	createRectRgn         = gdi32.NewProc("CreateRectRgn")
	combineRgn            = gdi32.NewProc("CombineRgn")
	deleteObject          = gdi32.NewProc("DeleteObject")
	createStreamOnHGlobal = ole32.NewProc("CreateStreamOnHGlobal")
	getHGlobalFromStream  = ole32.NewProc("GetHGlobalFromStream")
	globalLock            = kernel.NewProc("GlobalLock")
	globalUnlock          = kernel.NewProc("GlobalUnlock")
	globalSize            = kernel.NewProc("GlobalSize")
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
	controller     *comObject
	webView        *comObject
	hear           func(text string)
	loaded, closed bool
	opened         func(error)
	// WebView2 keeps these, where Go's collector doesn't look.
	handlers []*comHandler
}

// viewsKept holds the open views, for the same reason. Used on the main thread only.
var viewsKept = map[*windowsView]bool{}

func openNativeView(window application.Window, _, page string, hear func(text string)) (nativeView, error) {
	if window == nil || window.NativeWindow() == nil {
		return nil, errors.New("the window has no page")
	}
	done := make(chan error, 1)
	view := &windowsView{app: window, parent: uintptr(window.NativeWindow()), hear: hear}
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
		withInterfaceBrowser(func(environment *comObject, err error) {
			if err == nil && view.closed {
				err = errNoView
			}
			if err == nil {
				ready := view.handler(func(code uintptr, controller *comObject) { view.ready(code, controller, page) })
				err = environment.call(environmentCreateController, view.window, ready)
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
	const child, visible, clipSiblings, clipChildren = 0x40000000, 0x10000000, 0x04000000, 0x02000000
	width, height := v.pageSize()
	window, _, err := createWindowEx.Call(0, ptr(name), 0, child|visible|clipSiblings|clipChildren, 0, 0, uintptr(width), uintptr(height), v.parent, 0, 0, 0)
	if window == 0 {
		return fmt.Errorf("making the interface's window: %w", err)
	}
	v.window = window
	v.stack(false)
	return nil
}

func (v *windowsView) pageSize() (width, height int32) {
	var client windows.Rect
	getClientRect.Call(v.parent, ptr(&client))
	return max(1, client.Right), max(1, client.Bottom)
}

// stack puts the window over the app's page, or behind it.
func (v *windowsView) stack(over bool) {
	const noSize, noMove, noActivate = 0x1, 0x2, 0x10
	after := uintptr(1) // HWND_BOTTOM
	if over {
		after = 0 // HWND_TOP
	}
	setWindowPos.Call(v.window, after, 0, 0, 0, 0, noSize|noMove|noActivate)
}

// handler makes a handler that lasts as long as the view.
func (v *windowsView) handler(handle func(code uintptr, given *comObject)) uintptr {
	made := newHandler(handle)
	v.handlers = append(v.handlers, made)
	return ptr(made)
}

func (v *windowsView) ready(code uintptr, controller *comObject, page string) {
	if int32(code) < 0 || controller == nil {
		v.opened(fmt.Errorf("making the interface's view: %w", syscall.Errno(uint32(code))))
		return
	}
	controller.call(comAddRef)
	v.controller = controller
	if v.closed {
		v.end()
		return
	}
	v.opened(v.start(page))
}

// start sets the view up and loads page.
func (v *windowsView) start(page string) error {
	if err := v.controller.call(controllerGetWebView, ptr(&v.webView)); err != nil {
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
	return errors.Join(
		v.webView.call(webViewAddMessage, v.handler(func(_ uintptr, event *comObject) { v.message(event) }), ptr(&token)),
		v.webView.call(webViewAddPermission, v.handler(func(_ uintptr, event *comObject) { event.call(permissionPutState, permissionDeny) }), ptr(&token)),
		v.webView.call(webViewAddNewWindow, v.handler(func(_ uintptr, event *comObject) { event.call(newWindowPutHandled, 1) }), ptr(&token)),
		// Its page loads once, and nothing takes the view anywhere else.
		v.webView.call(webViewAddNavigation, v.handler(func(_ uintptr, event *comObject) {
			if v.loaded {
				event.call(navigationPutCancel, 1)
			}
			v.loaded = true
		}), ptr(&token)),
		v.webView.call(webViewNavigateToString, ptr(text)),
	)
}

// setBounds has the web view fill its window. A RECT goes by value, which each
// processor does its own way.
func (v *windowsView) setBounds(width, height int32) error {
	bounds := windows.Rect{Right: width, Bottom: height}
	if runtime.GOARCH == "arm64" {
		words := (*[2]uintptr)(unsafe.Pointer(&bounds))
		return v.controller.call(controllerPutBounds, words[0], words[1])
	}
	return v.controller.call(controllerPutBounds, ptr(&bounds))
}

func (v *windowsView) message(event *comObject) {
	var text *uint16
	if event.call(messageAsString, ptr(&text)) != nil || v.closed {
		return
	}
	said := windows.UTF16PtrToString(text)
	windows.CoTaskMemFree(unsafe.Pointer(text))
	// The page puts them in order.
	go v.hear(said)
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
		return v.webView.call(webViewPostText, ptr(said))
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
		return v.controller.call(controllerMoveFocus, focusProgrammatic)
	})
}

// picturesKept are the handlers of the pictures WebView2 is taking. Used on the
// main thread only.
var picturesKept = map[*comHandler]bool{}

func (v *windowsView) picture(done func(address string)) {
	application.InvokeAsync(func() {
		var stream *comObject
		if !v.closed && v.webView != nil {
			createStreamOnHGlobal.Call(0, 1, ptr(&stream))
		}
		if stream == nil {
			done("")
			return
		}
		var taken *comHandler
		taken = newHandler(func(code uintptr, _ *comObject) {
			address := ""
			if int32(code) >= 0 {
				address = pictureIn(stream)
			}
			stream.call(comRelease)
			delete(picturesKept, taken)
			go done(address)
		})
		picturesKept[taken] = true
		if err := v.webView.call(webViewCapturePreview, pictureJPEG, ptr(stream), ptr(taken)); err != nil {
			taken.handle(uintptr(uint32(0x80004005)), nil) // E_FAIL
		}
	})
}

// pictureIn is what WebView2 wrote to stream, as a data: address.
func pictureIn(stream *comObject) string {
	var memory uintptr
	getHGlobalFromStream.Call(ptr(stream), ptr(&memory))
	size, _, _ := globalSize.Call(memory)
	start, _, _ := globalLock.Call(memory)
	if start == 0 || size == 0 {
		return ""
	}
	defer globalUnlock.Call(memory)
	image := unsafe.Slice(*(**byte)(unsafe.Pointer(&start)), size)
	return "data:image/jpeg;base64," + base64.StdEncoding.EncodeToString(image)
}

func (v *windowsView) close() { application.InvokeAsync(v.end) }

// end closes the view, on the main thread. One still opening is closed as it
// is ready.
func (v *windowsView) end() {
	v.closed = true
	if v.controller != nil {
		v.controller.call(controllerClose)
		v.controller.call(comRelease)
		v.controller, v.webView = nil, nil
	}
	if v.window != 0 {
		destroyWindow.Call(v.window)
		v.window = 0
	}
	delete(viewsKept, v)
}
