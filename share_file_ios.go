//go:build ios

package main

// #cgo CFLAGS: -x objective-c -fobjc-arc
// #cgo LDFLAGS: -framework UIKit
// #include <stdlib.h>
// void marasiShareFile(unsigned int id, const char *path);
import "C"

import (
	"fmt"
	"os"
	"path/filepath"
	"sync"
	"unsafe"
)

// iOS has no save dialog (Wails' returns an error), so a Save As hands the
// file to the share sheet: Save to Files, AirDrop, Mail.
func init() {
	platformShareFile = shareFile
	platformPrepareShare = prepareShareFileIOS
}

var (
	shareLock    sync.Mutex
	shareNext    uint
	shareResults = map[uint]chan bool{}
)

// shareFile writes data to a temporary file named name, shows the share
// sheet for it and waits for the researcher. It returns name when the file
// went somewhere, "" when they cancelled.
func shareFile(name string, data []byte) (string, error) {
	target, err := prepareShareFileIOS(name)
	if err != nil {
		return "", err
	}
	if err := os.WriteFile(target.finalPath, data, 0600); err != nil {
		target.cleanup()
		return "", fmt.Errorf("sharing %s: %w", name, err)
	}
	return target.share()
}

// prepareShareFileIOS creates a temporary staging directory for streaming a
// large file directly to disk before presenting the iOS share sheet.
func prepareShareFileIOS(name string) (*shareFileTarget, error) {
	dir, err := os.MkdirTemp("", "marasi-share-")
	if err != nil {
		return nil, fmt.Errorf("sharing %s: %w", name, err)
	}
	base := filepath.Base(name)
	finalPath := filepath.Join(dir, base)
	return &shareFileTarget{
		dir:       dir,
		finalPath: finalPath,
		cleanup:   func() { _ = os.RemoveAll(dir) },
		share: func() (string, error) {
			defer os.RemoveAll(dir)
			return presentIOSShareSheet(finalPath, base)
		},
	}, nil
}

func presentIOSShareSheet(path, base string) (string, error) {
	done := make(chan bool, 1)
	shareLock.Lock()
	shareNext++
	id := shareNext
	shareResults[id] = done
	shareLock.Unlock()

	cpath := C.CString(path)
	defer C.free(unsafe.Pointer(cpath))
	C.marasiShareFile(C.uint(id), cpath)
	if !<-done {
		return "", nil
	}
	return base, nil
}

// marasiShareFileDone receives whether the share sheet sent the file.
//
//export marasiShareFileDone
func marasiShareFileDone(id C.uint, completed C.int) {
	shareLock.Lock()
	done, ok := shareResults[uint(id)]
	delete(shareResults, uint(id))
	shareLock.Unlock()
	if ok {
		done <- completed != 0
	}
}
