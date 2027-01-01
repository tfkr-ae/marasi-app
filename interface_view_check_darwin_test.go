//go:build viewcheck && !server && !ios

package main

import (
	"errors"
	"math"
	"syscall"
	"testing"
	"unsafe"

	"github.com/ebitengine/purego"
	"github.com/ebitengine/purego/objc"
	"github.com/wailsapp/wails/v3/pkg/application"
)

func checkPageWidth() float64 {
	return application.InvokeSyncWithResult(func() float64 {
		return objc.Send[cgRect](appWebView(checkWindow), objc.RegisterName("bounds")).Size.Width
	})
}

// colourAt is what the window shows at a point of the app's page. An app may
// look at its own window without asking.
func colourAt(x, y float64) (string, error) {
	graphics, err := purego.Dlopen("/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics", purego.RTLD_NOW|purego.RTLD_GLOBAL)
	if err != nil {
		return "", err
	}
	var (
		imageOf      func(bounds cgRect, list, window, options uint32) uintptr
		partOf       func(image uintptr, part cgRect) uintptr
		height       func(image uintptr) uint
		width        func(image uintptr) uint
		releaseImage func(image uintptr)
		colours      func() uintptr
		context      func(data unsafe.Pointer, width, height, bits, row uint, colours uintptr, info uint32) uintptr
		draw         func(context uintptr, at cgRect, image uintptr)
		release      func(context uintptr)
	)
	for name, function := range map[string]any{
		"CGWindowListCreateImage": &imageOf, "CGImageCreateWithImageInRect": &partOf, "CGImageGetHeight": &height, "CGImageGetWidth": &width, "CGImageRelease": &releaseImage,
		"CGColorSpaceCreateDeviceRGB": &colours, "CGBitmapContextCreate": &context, "CGContextDrawImage": &draw, "CGContextRelease": &release,
	} {
		purego.RegisterLibFunc(function, graphics, name)
	}
	var number uint32
	var size cgSize
	application.InvokeSync(func() {
		native := objc.ID(checkWindow.NativeWindow())
		number = uint32(objc.Send[int](native, objc.RegisterName("windowNumber")))
		size = objc.Send[cgRect](appWebView(checkWindow), objc.RegisterName("bounds")).Size
	})
	const thatWindow, noShadow = 1 << 3, 1 << 0
	image := imageOf(cgRect{cgPoint{math.Inf(1), math.Inf(1)}, cgSize{}}, thatWindow, number, noShadow)
	if image == 0 {
		return "", errors.New("no picture of the window")
	}
	defer releaseImage(image)
	// The title bar is above the page.
	scale := float64(width(image)) / size.Width
	part := partOf(image, cgRect{cgPoint{x * scale, float64(height(image)) - (size.Height-y)*scale}, cgSize{1, 1}})
	if part == 0 {
		return "", errors.New("the point is outside the window")
	}
	defer releaseImage(part)
	var pixel [4]uint8
	const alphaLast = 1
	into := context(unsafe.Pointer(&pixel), 1, 1, 8, 4, colours(), alphaLast)
	draw(into, cgRect{Size: cgSize{1, 1}}, part)
	release(into)
	return colourName(pixel[0], pixel[1], pixel[2]), nil
}

func terminateCheckView(t *testing.T, view nativeView) {
	t.Helper()
	v := view.(*appleView)
	pid := application.InvokeSyncWithResult(func() int32 {
		const sel = "_webProcessIdentifier"
		if !objc.Send[bool](v.view, objc.RegisterName("respondsToSelector:"), objc.RegisterName(sel)) {
			return 0
		}
		return objc.Send[int32](v.view, objc.RegisterName(sel))
	})
	if pid <= 0 {
		t.Skip("WKWebView does not expose _webProcessIdentifier on this macOS")
	}
	if err := syscall.Kill(int(pid), syscall.SIGKILL); err != nil {
		t.Fatalf("killing WebContent process %d: %v", pid, err)
	}
}
