package main

import (
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
)

const (
	defaultOpenFileMaxBytes = 5 * 1024 * 1024
	maxOpenFileBytes        = 20 * 1024 * 1024
	// openFileEnv, when set in a -tags server build, names the file OpenFile
	// returns in place of a native file dialog (frontend/interface-checks).
	// Release builds never read it.
	openFileEnv = "MARASI_OPEN_FILE"
)

// OpenedFile is the filename and base64-encoded bytes returned by OpenFile.
// The filesystem path is never exposed to the caller.
type OpenedFile struct {
	Name          string `json:"name"`
	ContentBase64 string `json:"content_base64"`
}

// OpenFile asks the researcher to pick one existing file through the
// platform's native file or document picker (desktop, iOS, Android; or
// MARASI_OPEN_FILE in -tags server builds) and returns its base name and
// base64-encoded contents, capped at maxBytes (default 5 MiB, hard ceiling
// 20 MiB). It returns nil when cancelled.
func (a *App) OpenFile(title string, accept []string, maxBytes int) (*OpenedFile, error) {
	if title == "" {
		title = "Open File"
	}
	if maxBytes == 0 {
		maxBytes = defaultOpenFileMaxBytes
	}
	if maxBytes < 0 || maxBytes > maxOpenFileBytes {
		return nil, fmt.Errorf("invalid_argument: max_bytes must be between 1 and %d", maxOpenFileBytes)
	}
	if a.openFileDialog == nil {
		return nil, errors.New("file dialogs not available")
	}

	filters := buildOpenFileFilters(accept)
	path, err := a.openFileDialog(openDialogOptions{
		Title:   title,
		Filters: filters,
	})
	if err != nil || path == "" {
		return nil, err
	}

	f, err := os.Open(path)
	if err != nil {
		return nil, fmt.Errorf("reading %s: %w", filepath.Base(path), err)
	}
	defer f.Close()

	data, err := io.ReadAll(io.LimitReader(f, int64(maxBytes)+1))
	if err != nil {
		return nil, fmt.Errorf("reading %s: %w", filepath.Base(path), err)
	}
	if len(data) > maxBytes {
		return nil, fmt.Errorf("file_too_large: %s exceeds the %d byte limit", filepath.Base(path), maxBytes)
	}

	return &OpenedFile{
		Name:          filepath.Base(path),
		ContentBase64: base64.StdEncoding.EncodeToString(data),
	}, nil
}

// buildOpenFileFilters converts a list of file extensions such as ".json" or
// "*.pem" into native file dialog filters, always ending with All Files.
func buildOpenFileFilters(accept []string) []fileFilter {
	var patterns []string
	seen := make(map[string]struct{}, len(accept))
	for _, raw := range accept {
		ext := strings.TrimSpace(raw)
		ext = strings.TrimPrefix(ext, "*")
		ext = strings.TrimPrefix(ext, ".")
		if ext == "" || len(ext) > 32 || !isSafeExtension(ext) {
			continue
		}
		pat := "*." + ext
		if _, ok := seen[pat]; ok {
			continue
		}
		seen[pat] = struct{}{}
		patterns = append(patterns, pat)
	}
	var filters []fileFilter
	if len(patterns) > 0 {
		joined := strings.Join(patterns, ";")
		filters = append(filters, fileFilter{
			DisplayName: fmt.Sprintf("Allowed Files (%s)", joined),
			Pattern:     joined,
		})
	}
	filters = append(filters, fileFilter{DisplayName: "All Files (*.*)", Pattern: "*.*"})
	return filters
}

func isSafeExtension(ext string) bool {
	for i := 0; i < len(ext); i++ {
		c := ext[i]
		if (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '-' || c == '_' || c == '+' {
			continue
		}
		return false
	}
	return true
}

// serverOpenFileDialog returns the MARASI_OPEN_FILE stand-in path for -tags
// server builds, or "" when unset or absent so headless tests can exercise
// both file selection and cancellation.
func serverOpenFileDialog(openDialogOptions) (string, error) {
	path := os.Getenv(openFileEnv)
	if path == "" {
		return "", nil
	}
	if _, err := os.Stat(path); errors.Is(err, os.ErrNotExist) {
		return "", nil
	}
	return path, nil
}
