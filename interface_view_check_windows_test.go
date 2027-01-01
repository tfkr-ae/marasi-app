//go:build viewcheck && !server

package main

import (
	"errors"
	"testing"

	"github.com/wailsapp/wails/v3/pkg/application"
	"golang.org/x/sys/windows"
)

// checkSize is the app's page's size on the screen.
func checkSize() (size windows.Rect) {
	application.InvokeSync(func() { getClientRect.Call(uintptr(checkWindow.NativeWindow()), ptr(&size)) })
	return size
}

func checkScale() float64 {
	dpi, _, _ := user32.NewProc("GetDpiForWindow").Call(uintptr(checkWindow.NativeWindow()))
	return float64(dpi) / 96
}

func checkPageWidth() float64 { return float64(checkSize().Right) / checkScale() }

// colourAt is what the screen shows at a point of the app's page.
func colourAt(x, y float64) (string, error) {
	corner := struct{ x, y int32 }{int32(x * checkScale()), int32(y * checkScale())}
	user32.NewProc("ClientToScreen").Call(uintptr(checkWindow.NativeWindow()), ptr(&corner))
	screen, _, _ := user32.NewProc("GetDC").Call(0)
	defer user32.NewProc("ReleaseDC").Call(0, screen)
	colour, _, _ := gdi32.NewProc("GetPixel").Call(screen, uintptr(corner.x), uintptr(corner.y))
	if uint32(colour) == 0xFFFFFFFF {
		return "", errors.New("the point is off the screen")
	}
	return colourName(uint8(colour), uint8(colour>>8), uint8(colour>>16)), nil
}

// ICoreWebView2CallDevToolsProtocolMethodCompletedHandler from WebView2.idl.
var devToolsCompletedHandlerID = windows.GUID{Data1: 0x5C4889F0, Data2: 0x5EF6, Data3: 0x4C5A, Data4: [8]byte{0x95, 0x2C, 0xD8, 0xF1, 0xB9, 0x2D, 0x05, 0x74}}

func terminateCheckView(t *testing.T, view nativeView) {
	t.Helper()
	v := view.(*windowsView)
	err := application.InvokeSyncWithError(func() error {
		method, err := windows.UTF16PtrFromString("Page.crash")
		if err != nil {
			return err
		}
		params, err := windows.UTF16PtrFromString("{}")
		if err != nil {
			return err
		}
		done := handler(v, devToolsCompletedHandlerID, func(uintptr, *com[unknownMethods]) {})
		return v.webView.call(v.webView.methods.callDevToolsProtocolMethod, ptr(method), ptr(params), done)
	})
	if err != nil {
		t.Fatalf("crashing WebView2 renderer: %v", err)
	}
}
