//go:build !server

package main

import (
	"fmt"
	"log"
	"net/url"
	"reflect"
	"strings"
	"sync/atomic"
	"syscall"
	"unsafe"

	"golang.org/x/sys/windows"
)

// What the browser itself does with a link. The app asks before a link of an
// extension's interface opens, but only its click reaches the page: "Save link
// as" in the menu, a drop, and a middle click in a frame the interface made
// would each send the address, and what it carries, with no question asked.
// Wails has no option for them and no way to the web view's events, so they are
// asked for here, over COM.

// The names WebView2 gives the items that a frame's menu keeps: none of them
// takes an address anywhere but the clipboard.
var frameMenuItems = map[string]bool{
	"undo": true, "redo": true, "cut": true, "copy": true, "paste": true, "pasteAndMatchStyle": true,
	"selectAll": true, "delete": true, "emoji": true, "copyLinkLocation": true, "copyImage": true,
	"copyImageLocation": true, "spellcheck": true, "inspectElement": true,
}

// Places in the interfaces' method tables, which COM never changes.
const (
	comQueryInterface = 0
	comRelease        = 2

	webViewAddNavigationStarting   = 7
	webViewAddNewWindowRequested   = 44
	webView11AddContextMenuRequest = 100

	navigationURI       = 3
	navigationPutCancel = 8

	newWindowPutHandled = 6

	menuArgsItems  = 3
	menuArgsTarget = 4

	menuTargetPageURI  = 6
	menuTargetFrameURI = 7

	menuItemsCount    = 3
	menuItemsAt       = 4
	menuItemsRemoveAt = 5

	menuItemName = 3
	menuItemKind = 8

	menuItemKindSeparator = 3
)

var webView11 = windows.GUID{Data1: 0x0be78e56, Data2: 0xc193, Data3: 0x4051, Data4: [8]byte{0xb9, 0x43, 0x23, 0xb4, 0x60, 0xc0, 0x8b, 0xdb}}

// comObject is any COM object: a pointer to its table of methods.
type comObject struct{ methods *[1 << 10]uintptr }

func (o *comObject) call(method int, args ...uintptr) error {
	all := append([]uintptr{uintptr(unsafe.Pointer(o))}, args...)
	if hr, _, _ := syscall.SyscallN(o.methods[method], all...); int32(hr) < 0 {
		return syscall.Errno(hr)
	}
	return nil
}

func (o *comObject) release() {
	if o != nil {
		o.call(comRelease)
	}
}

// object is what `method` gives, which the caller releases.
func (o *comObject) object(method int, args ...uintptr) (given *comObject, err error) {
	err = o.call(method, append(args, uintptr(unsafe.Pointer(&given)))...)
	return given, err
}

func (o *comObject) number(method int) (n int32, err error) {
	err = o.call(method, uintptr(unsafe.Pointer(&n)))
	return n, err
}

func (o *comObject) text(method int) (string, error) {
	var text *uint16
	if err := o.call(method, uintptr(unsafe.Pointer(&text))); err != nil {
		return "", err
	}
	defer windows.CoTaskMemFree(unsafe.Pointer(text))
	return windows.UTF16PtrToString(text), nil
}

// newComHandler is an event handler that lasts for the app's run. WebView2
// calls it on the window's thread.
func newComHandler(handle func(args *comObject)) *comObject {
	return &comObject{methods: &[1 << 10]uintptr{
		windows.NewCallback(func(this, _ uintptr, given *uintptr) uintptr { *given = this; return 0 }),
		windows.NewCallback(func(uintptr) uintptr { return 1 }),
		windows.NewCallback(func(uintptr) uintptr { return 1 }),
		windows.NewCallback(func(_, _ uintptr, args *comObject) uintptr { handle(args); return 0 }),
	}}
}

// linksKept is whether an interface is on screen. Without one, menus and new
// windows are as WebView2 has them.
var linksKept atomic.Bool

func keepLinksOfInterfaces(kept bool) { linksKept.Store(kept) }

var (
	onMenu = newComHandler(func(args *comObject) {
		if linksKept.Load() {
			logged("a frame's menu", keepFrameItems(args))
		}
	})
	onNewWindow = newComHandler(func(args *comObject) {
		if linksKept.Load() {
			logged("a new window", args.call(newWindowPutHandled, 1))
		}
	})
	onNavigation = newComHandler(func(args *comObject) { logged("where the page goes", stayOnPage(args)) })
)

func logged(what string, err error) {
	if err != nil {
		log.Printf("[!] checking %s: %v", what, err)
	}
}

// keepFrameLinksIn has the web view of chromium, Wails' *edge.Chromium, ask
// about its menus and where its page goes.
func keepFrameLinksIn(chromium reflect.Value) error {
	field := chromium.Elem().FieldByName("webview")
	if !field.IsValid() || field.IsNil() {
		return fmt.Errorf("there is no web view")
	}
	webView := (*comObject)(field.UnsafePointer())
	newer, err := webView.object(comQueryInterface, uintptr(unsafe.Pointer(&webView11)))
	if err != nil {
		return fmt.Errorf("this WebView2 doesn't ask about menus: %w", err)
	}
	defer newer.release()
	var token int64
	if err := newer.call(webView11AddContextMenuRequest, uintptr(unsafe.Pointer(onMenu)), uintptr(unsafe.Pointer(&token))); err != nil {
		return err
	}
	if err := webView.call(webViewAddNewWindowRequested, uintptr(unsafe.Pointer(onNewWindow)), uintptr(unsafe.Pointer(&token))); err != nil {
		return err
	}
	return webView.call(webViewAddNavigationStarting, uintptr(unsafe.Pointer(onNavigation)), uintptr(unsafe.Pointer(&token)))
}

// keepFrameItems leaves a menu asked for in a frame what frameMenuItems names.
func keepFrameItems(args *comObject) error {
	target, err := args.object(menuArgsTarget)
	if err != nil {
		return err
	}
	defer target.release()
	// WebView2 159 says of the page itself that it isn't the main frame, so
	// their addresses tell. No interface's frame can have the app's.
	page, pageErr := target.text(menuTargetPageURI)
	frame, frameErr := target.text(menuTargetFrameURI)
	if pageErr == nil && frameErr == nil && frame == page && isAppPage(page) {
		return nil
	}
	items, err := args.object(menuArgsItems)
	if err != nil {
		return err
	}
	defer items.release()
	count, err := items.number(menuItemsCount)
	if err != nil {
		return err
	}
	// No separator stays at either end, or beside another.
	below := false
	for i := count - 1; i >= 0; i-- {
		keep, separator := false, false
		if item, err := items.object(menuItemsAt, uintptr(i)); err == nil {
			kind, _ := item.number(menuItemKind)
			name, _ := item.text(menuItemName)
			item.release()
			separator = kind == menuItemKindSeparator
			keep = frameMenuItems[name] || (separator && below)
		}
		if keep {
			below = !separator
			count = i
		} else if err := items.call(menuItemsRemoveAt, uintptr(i)); err != nil {
			return err
		}
	}
	return nil
}

// stayOnPage refuses to take the app's page anywhere else, whatever tries. The
// request may be on its way by then, so this only keeps the window: a dropped
// link opens a new window, which never asks for the page (onNewWindow).
func stayOnPage(args *comObject) error {
	uri, err := args.text(navigationURI)
	if err == nil && isAppPage(uri) {
		return nil
	}
	return args.call(navigationPutCancel, 1)
}

func isAppPage(uri string) bool {
	u, err := url.Parse(strings.TrimPrefix(uri, "blob:"))
	return uri == "about:blank" || (err == nil && u.Scheme == "http" && u.User == nil && u.Hostname() == "wails.localhost")
}
