//go:build !ios

package main

// Only iOS scans through Go; Android uses its own scanner (androidScan.js)
// and the desktop app pairs by pasting the payload.

func qrScanStart(QRScanRect) error { return errQRScanUnsupported }
func qrScanMove(QRScanRect) error  { return errQRScanUnsupported }
func qrScanStop() error            { return nil }
