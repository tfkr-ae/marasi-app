package main

import (
	"encoding/json"
	"fmt"
	"mime"
	"os"
	"path/filepath"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// Android has no save dialog (Wails' returns an error), so a Save As hands
// the file to the share sheet: Drive, Files, Gmail. The file goes in
// share/ under the app's files directory, which the FileProvider serves
// (build/android/.../xml/file_paths.xml). Android doesn't report whether
// the researcher picked a target, so the name comes back either way.
func init() {
	platformShareFile = shareFileAndroid
	platformPrepareShare = prepareShareFileAndroid
}

func shareFileAndroid(name string, data []byte) (string, error) {
	target, err := prepareShareFileAndroid(name)
	if err != nil {
		return "", err
	}
	if err := os.WriteFile(target.finalPath, data, 0600); err != nil {
		target.cleanup()
		return "", fmt.Errorf("sharing %s: %w", name, err)
	}
	return target.share()
}

// prepareShareFileAndroid ensures the FileProvider share/ directory exists so
// download_file.go can stream into a temp file there and atomically rename it
// to finalPath without copying or buffering in memory.
func prepareShareFileAndroid(name string) (*shareFileTarget, error) {
	home, err := os.UserHomeDir()
	if err != nil {
		return nil, fmt.Errorf("sharing %s: %w", name, err)
	}
	dir := filepath.Join(home, "share")
	if err := os.MkdirAll(dir, 0700); err != nil {
		return nil, fmt.Errorf("sharing %s: %w", name, err)
	}
	base := filepath.Base(name)
	finalPath := filepath.Join(dir, base)
	return &shareFileTarget{
		dir:       dir,
		finalPath: finalPath,
		// download_file.go removes its own temp file on cancel/error.
		cleanup: func() {},
		share: func() (string, error) {
			// Keep only the newly shared file so old exports do not accumulate.
			if entries, err := os.ReadDir(dir); err == nil {
				for _, entry := range entries {
					if entry.Name() != base {
						_ = os.RemoveAll(filepath.Join(dir, entry.Name()))
					}
				}
			}
			kind := mime.TypeByExtension(filepath.Ext(base))
			if kind == "" {
				kind = "application/octet-stream"
			}
			payload, _ := json.Marshal(map[string]string{"file": finalPath, "mime": kind, "name": base})
			application.Android.Share(string(payload))
			return base, nil
		},
	}, nil
}
