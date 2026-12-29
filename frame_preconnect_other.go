//go:build !windows || server

package main

// turnOffFramePreconnect is for Windows. macOS and Linux turn preconnect off
// where they turn WebRTC off (frame_webrtc_darwin.m, frame_webrtc_linux.go).
func turnOffFramePreconnect() {}
