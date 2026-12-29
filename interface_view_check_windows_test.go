//go:build viewcheck && !server

package main

import (
	"errors"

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
