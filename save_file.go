package main

import (
	"encoding/base64"
	"fmt"
	"os"
	"path/filepath"
)

// writeSavedFile writes what SaveFileAs saves. Tests replace it.
var writeSavedFile = func(path string, data []byte) error {
	return os.WriteFile(path, data, 0600)
}

// SaveFileAs asks where to save bytes the frontend fetched from the service
// (contentBase64, standard base64) and writes them there: the CA
// certificate, a report, an artifact. The dialog suggests defaultName's base
// name in Downloads and offers filterName (filterPattern,
// such as "*.crt"; none when empty) and All Files. It returns the saved
// path, or "" when the user cancelled.
func (a *App) SaveFileAs(title, defaultName, filterName, filterPattern, contentBase64 string) (string, error) {
	data, err := base64.StdEncoding.DecodeString(contentBase64)
	if err != nil {
		return "", fmt.Errorf("saving %s: the content is not base64: %w", defaultName, err)
	}
	var filters []fileFilter
	if filterPattern != "" {
		filters = append(filters, fileFilter{DisplayName: filterName, Pattern: filterPattern})
	}
	filters = append(filters, fileFilter{DisplayName: "All Files (*.*)", Pattern: "*.*"})
	return a.saveBytes(title, defaultName, filters, data)
}

// saveBytes shares data on mobile, or asks where to save it in Downloads
// (suggesting defaultName's base name) and writes it through writeSavedFile.
// It returns the saved path or shared name, or "" when cancelled.
func (a *App) saveBytes(title, defaultName string, filters []fileFilter, data []byte) (string, error) {
	if a.shareFile != nil {
		return a.shareFile(filepath.Base(defaultName), data)
	}
	home, _ := os.UserHomeDir()
	path, err := a.saveFileDialog(saveDialogOptions{
		DefaultDirectory: filepath.Join(home, "Downloads"),
		// Only the name: an artifact's name comes from the service.
		DefaultFilename: filepath.Base(defaultName),
		Title:           title,
		Filters:         filters,
	})
	if err != nil || path == "" {
		return "", err
	}
	if err := writeSavedFile(path, data); err != nil {
		return "", fmt.Errorf("saving %s: %w", path, err)
	}
	return path, nil
}
