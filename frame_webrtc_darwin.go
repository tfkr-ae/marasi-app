//go:build !server

package main

import (
	_ "embed"
	"unsafe"

	"github.com/wailsapp/wails/v3/pkg/application"
)

/*
#cgo LDFLAGS: -framework WebKit
#include <stdlib.h>
void marasiAddFrameScript(const char *source);
*/
import "C"

//go:embed resources/frames/webrtc_off.js
var frameWebRTCOff string

// turnOffFrameWebRTC keeps WebRTC out of every frame of the web views Wails
// makes from here on, on macOS and iOS (frame_webrtc_darwin.m).
func turnOffFrameWebRTC(*application.Options) {
	source := C.CString(frameWebRTCOff)
	defer C.free(unsafe.Pointer(source))
	C.marasiAddFrameScript(source)
}
