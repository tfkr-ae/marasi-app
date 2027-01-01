//go:build viewcheck && !server && !android && !gtk3

package main

import (
	"bytes"
	"errors"
	"image/png"
	"os/exec"
	"testing"

	"github.com/wailsapp/wails/v3/pkg/application"
)

func checkPageWidth() float64 {
	return application.InvokeSyncWithResult(func() float64 {
		return float64(gtk_widget_get_width(webViewIn(uintptr(checkWindow.NativeWindow()))))
	})
}

// colourAt is what the screen shows at a point of the app's page, which starts
// where its red does.
func colourAt(x, y float64) (string, error) {
	shot, err := exec.Command("import", "-window", "root", "png:-").Output()
	if err != nil {
		return "", err
	}
	screen, err := png.Decode(bytes.NewReader(shot))
	if err != nil {
		return "", err
	}
	at := func(x, y int) string {
		r, g, b, _ := screen.At(x, y).RGBA()
		return colourName(uint8(r>>8), uint8(g>>8), uint8(b>>8))
	}
	for top := range screen.Bounds().Dy() {
		for left := range screen.Bounds().Dx() {
			if at(left, top) == "red" {
				return at(left+int(x), top+int(y)), nil
			}
		}
	}
	return "", errors.New("the page isn't on the screen")
}

func terminateCheckView(t *testing.T, view nativeView) {
	t.Helper()
	v := view.(*linuxView)
	application.InvokeSync(func() {
		webkit_web_view_terminate_web_process(v.view)
	})
}
