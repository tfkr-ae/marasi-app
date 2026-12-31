package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

// Domain-blind streaming HTTP download to disk (desktop save dialog) or to
// the platform share sheet (iOS/Android).
//
// Large files such as `.marasi` project exports cannot be buffered in WebView
// JS memory or base64-encoded over IPC. DownloadFileAs streams the HTTP
// response body directly into a temporary file in the destination directory,
// emits throttled "file-download-progress" events to the calling window,
// atomically renames the temporary file into place on completion, and removes
// the temporary file on any cancellation, network drop, or write error.

const (
	fileDownloadProgressEvent = "file-download-progress"

	// exportFileEnv, when set in a -tags server build, names the destination
	// file for DownloadFileAs instead of showing the native save dialog (which
	// server mode does not have). Release builds never read it.
	exportFileEnv = "MARASI_EXPORT_FILE"

	// defaultDownloadIdleTimeout bounds silence while streaming response bytes
	// so a half-open TCP socket fails cleanly instead of hanging forever.
	defaultDownloadIdleTimeout = 60 * time.Second

	// defaultDownloadProgressInterval throttles progress events sent to the UI.
	defaultDownloadProgressInterval = 75 * time.Millisecond

	downloadBufferSize  = 32 * 1024
	downloadErrBodySize = 64 * 1024
)

// DownloadRequest describes an authenticated HTTP GET to stream to disk or
// share on mobile. Passwords are never logged or included in returned errors.
type DownloadRequest struct {
	TransferID    string            `json:"transferId"`
	Title         string            `json:"title"`
	DefaultName   string            `json:"defaultName"`
	FilterName    string            `json:"filterName"`
	FilterPattern string            `json:"filterPattern"`
	URL           string            `json:"url"`
	Password      string            `json:"password"`
	Headers       map[string]string `json:"headers,omitempty"`
}

// DownloadProgress is emitted on "file-download-progress" to the calling window
// while DownloadFileAs runs.
type DownloadProgress struct {
	TransferID string `json:"transferId"`
	Phase      string `json:"phase"` // "connecting", "downloading", "sharing"
	Received   int64  `json:"received"`
	Total      int64  `json:"total"` // -1 when Content-Length is unknown
}

type activeDownload struct {
	windowID uint
	cancel   context.CancelFunc
}

type fileDownloads struct {
	mu     sync.Mutex
	active map[string]activeDownload

	// Test/configuration overrides; zero values use the defaults above.
	httpClient       *http.Client
	sharedHTTPClient *http.Client
	idleTimeout      time.Duration
	progressInterval time.Duration
}

func (d *fileDownloads) begin(parent context.Context, windowID uint, transferID string) (context.Context, error) {
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.active == nil {
		d.active = map[string]activeDownload{}
	}
	if _, exists := d.active[transferID]; exists {
		return nil, fmt.Errorf("download %s is already in progress", transferID)
	}
	ctx, cancel := context.WithCancel(parent)
	d.active[transferID] = activeDownload{windowID: windowID, cancel: cancel}
	return ctx, nil
}

func (d *fileDownloads) finish(transferID string) {
	d.mu.Lock()
	entry, ok := d.active[transferID]
	delete(d.active, transferID)
	d.mu.Unlock()
	if ok && entry.cancel != nil {
		entry.cancel()
	}
}

func (d *fileDownloads) cancel(transferID string) {
	d.mu.Lock()
	entry, ok := d.active[transferID]
	d.mu.Unlock()
	if ok && entry.cancel != nil {
		entry.cancel()
	}
}

func (d *fileDownloads) cancelWindow(windowID uint) {
	if windowID == noWindow {
		return
	}
	d.mu.Lock()
	var cancels []context.CancelFunc
	for _, entry := range d.active {
		if entry.windowID == windowID && entry.cancel != nil {
			cancels = append(cancels, entry.cancel)
		}
	}
	d.mu.Unlock()
	for _, cancel := range cancels {
		cancel()
	}
}

func (d *fileDownloads) cancelAll() {
	d.mu.Lock()
	var cancels []context.CancelFunc
	for _, entry := range d.active {
		if entry.cancel != nil {
			cancels = append(cancels, entry.cancel)
		}
	}
	d.mu.Unlock()
	for _, cancel := range cancels {
		cancel()
	}
}

func (d *fileDownloads) client() *http.Client {
	if d.httpClient != nil {
		return d.httpClient
	}
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.sharedHTTPClient == nil {
		// Direct connection: never route through Marasi's own MITM proxy,
		// never auto-decompress binary downloads, and dial a fresh socket.
		d.sharedHTTPClient = &http.Client{
			Transport: &http.Transport{
				Proxy:               nil,
				DisableKeepAlives:   true,
				DisableCompression:  true,
				DialContext:         (&net.Dialer{Timeout: 10 * time.Second, KeepAlive: 30 * time.Second}).DialContext,
				TLSHandshakeTimeout: 10 * time.Second,
			},
		}
	}
	return d.sharedHTTPClient
}

func (d *fileDownloads) getIdleTimeout() time.Duration {
	if d.idleTimeout > 0 {
		return d.idleTimeout
	}
	return defaultDownloadIdleTimeout
}

func (d *fileDownloads) getProgressInterval() time.Duration {
	if d.progressInterval > 0 {
		return d.progressInterval
	}
	return defaultDownloadProgressInterval
}

// DownloadFileAs streams an HTTP GET response directly to a file chosen via
// the native save dialog (desktop) or staged for the platform share sheet
// (iOS/Android), emitting "file-download-progress" events to the calling
// window. It returns the saved path (desktop) or shared filename (mobile), or
// "" when the researcher cancelled the save dialog or share sheet.
func (a *App) DownloadFileAs(ctx context.Context, req DownloadRequest) (string, error) {
	transferID := strings.TrimSpace(req.TransferID)
	if transferID == "" {
		return "", errors.New("transfer id is required")
	}
	targetURL, err := validateDownloadURL(req.URL)
	if err != nil {
		return "", err
	}
	baseName := sanitizeDownloadName(req.DefaultName)

	windowID := callingWindow(ctx)
	parentCtx := a.ctx
	if parentCtx == nil {
		parentCtx = context.Background()
	}
	downloadCtx, err := a.downloads.begin(parentCtx, windowID, transferID)
	if err != nil {
		return "", err
	}
	defer a.downloads.finish(transferID)

	var (
		destDir     string
		destPath    string
		shareTarget *shareFileTarget
		shared      bool
	)
	if a.prepareShare != nil {
		shareTarget, err = a.prepareShare(baseName)
		if err != nil {
			return "", codedError("preparing file to share", codeDownloadWriteFailed, err)
		}
		defer func() {
			if !shared && shareTarget.cleanup != nil {
				shareTarget.cleanup()
			}
		}()
		destDir = shareTarget.dir
		destPath = shareTarget.finalPath
	} else {
		destPath, err = a.chooseDownloadPath(req, baseName)
		if err != nil {
			return "", err
		}
		if destPath == "" {
			return "", nil
		}
		destDir = filepath.Dir(destPath)
	}

	if downloadCtx.Err() != nil {
		return "", codedError("downloading file", codeDownloadCancelled, context.Canceled)
	}

	emitProgress := func(phase string, received, total int64) {
		a.sendTo(windowID, fileDownloadProgressEvent, DownloadProgress{
			TransferID: transferID,
			Phase:      phase,
			Received:   received,
			Total:      total,
		})
	}
	emitProgress("connecting", 0, -1)

	// Separate inner context so the idle read watchdog can unblock resp.Body.Read
	// without being confused with a user-initiated cancellation on downloadCtx.
	reqCtx, reqCancel := context.WithCancel(downloadCtx)
	defer reqCancel()

	httpReq, err := http.NewRequestWithContext(reqCtx, http.MethodGet, targetURL, nil)
	if err != nil {
		return "", fmt.Errorf("creating download request: %w", err)
	}
	for k, v := range req.Headers {
		if strings.EqualFold(k, "authorization") || strings.TrimSpace(k) == "" {
			continue
		}
		httpReq.Header.Set(k, v)
	}
	if req.Password != "" {
		httpReq.Header.Set("Authorization", "Bearer "+req.Password)
	}

	resp, err := a.downloads.client().Do(httpReq)
	if err != nil {
		if downloadCtx.Err() != nil {
			return "", codedError("downloading file", codeDownloadCancelled, context.Canceled)
		}
		return "", codedError("downloading file", codeDownloadUnreachable, sanitizeDownloadError(err))
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return "", downloadHTTPError(resp)
	}

	total := resp.ContentLength
	emitProgress("downloading", 0, total)

	tempFile, err := os.CreateTemp(destDir, ".marasi-download-*")
	if err != nil {
		return "", codedError("creating temporary file", codeDownloadWriteFailed, err)
	}
	tempPath := tempFile.Name()
	tempClosed := false
	committed := false
	defer func() {
		if !tempClosed {
			_ = tempFile.Close()
		}
		if !committed {
			_ = os.Remove(tempPath)
		}
	}()

	idleTimeout := a.downloads.getIdleTimeout()
	idleTimer := time.AfterFunc(idleTimeout, reqCancel)
	defer idleTimer.Stop()

	progressInterval := a.downloads.getProgressInterval()
	lastEmit := time.Now()
	buf := make([]byte, downloadBufferSize)
	var received int64

	for {
		n, readErr := resp.Body.Read(buf)
		if n > 0 {
			idleTimer.Reset(idleTimeout)
			if _, writeErr := tempFile.Write(buf[:n]); writeErr != nil {
				return "", codedError("writing file", codeDownloadWriteFailed, writeErr)
			}
			received += int64(n)
			if time.Since(lastEmit) >= progressInterval {
				emitProgress("downloading", received, total)
				lastEmit = time.Now()
			}
		}
		if readErr != nil {
			if errors.Is(readErr, io.EOF) {
				break
			}
			if downloadCtx.Err() != nil {
				return "", codedError("downloading file", codeDownloadCancelled, context.Canceled)
			}
			return "", codedError("downloading file", codeDownloadInterrupted, sanitizeDownloadError(readErr))
		}
	}

	if downloadCtx.Err() != nil {
		return "", codedError("downloading file", codeDownloadCancelled, context.Canceled)
	}
	if total >= 0 && received != total {
		return "", codedError("downloading file", codeDownloadInterrupted, io.ErrUnexpectedEOF)
	}

	// Close before rename (required on Windows and flushes OS write errors).
	closeErr := tempFile.Close()
	tempClosed = true
	if closeErr != nil {
		return "", codedError("closing file", codeDownloadWriteFailed, closeErr)
	}

	if err := os.Rename(tempPath, destPath); err != nil {
		return "", codedError("saving file", codeDownloadWriteFailed, err)
	}
	committed = true

	if shareTarget != nil {
		emitProgress("sharing", received, total)
		shared = true
		return shareTarget.share()
	}

	emitProgress("downloading", received, total)
	return destPath, nil
}

// CancelDownload cancels an in-flight DownloadFileAs transfer by transferID.
// Any partial temporary file is removed and the destination path is untouched.
func (a *App) CancelDownload(transferID string) {
	a.downloads.cancel(strings.TrimSpace(transferID))
}

func (a *App) chooseDownloadPath(req DownloadRequest, baseName string) (string, error) {
	if serverBuild {
		if envPath := strings.TrimSpace(os.Getenv(exportFileEnv)); envPath != "" {
			return envPath, nil
		}
	}
	if a.saveFileDialog == nil {
		return "", codedError("choosing where to save", codeSaveDialogUnavailable, errors.New("file dialogs not available"))
	}
	var filters []fileFilter
	if req.FilterPattern != "" {
		filters = append(filters, fileFilter{DisplayName: req.FilterName, Pattern: req.FilterPattern})
	}
	filters = append(filters, fileFilter{DisplayName: "All Files (*.*)", Pattern: "*.*"})
	home, _ := os.UserHomeDir()
	path, err := a.saveFileDialog(saveDialogOptions{
		DefaultDirectory: filepath.Join(home, "Downloads"),
		DefaultFilename:  baseName,
		Title:            req.Title,
		Filters:          filters,
	})
	if err != nil {
		if serverBuild || strings.Contains(err.Error(), "file dialogs not available") {
			return "", codedError("choosing where to save", codeSaveDialogUnavailable, err)
		}
		return "", err
	}
	return path, nil
}

func validateDownloadURL(raw string) (string, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return "", errors.New("download url is required")
	}
	u, err := url.Parse(trimmed)
	if err != nil {
		return "", fmt.Errorf("invalid download url: %w", err)
	}
	scheme := strings.ToLower(u.Scheme)
	if scheme != "http" && scheme != "https" {
		return "", fmt.Errorf("unsupported download scheme %q", u.Scheme)
	}
	if u.Hostname() == "" {
		return "", errors.New("download url has no host")
	}
	u.Scheme = scheme
	u.User = nil
	u.Fragment = ""
	return u.String(), nil
}

func sanitizeDownloadName(raw string) string {
	// Normalize both POSIX and Windows separators before taking the base name.
	clean := strings.ReplaceAll(strings.TrimSpace(raw), "\\", "/")
	base := filepath.Base(clean)
	if base == "" || base == "." || base == ".." || base == string(filepath.Separator) || base == "/" {
		return "download"
	}
	return base
}

func downloadHTTPError(resp *http.Response) error {
	bodyBytes, _ := io.ReadAll(io.LimitReader(resp.Body, downloadErrBodySize))
	var envelope struct {
		Error   string `json:"error"`
		Message string `json:"message"`
	}
	if len(bodyBytes) > 0 && json.Unmarshal(bodyBytes, &envelope) == nil && strings.TrimSpace(envelope.Error) != "" {
		msg := strings.TrimSpace(envelope.Message)
		if msg == "" {
			msg = resp.Status
		}
		return codedError("downloading file", strings.TrimSpace(envelope.Error), errors.New(msg))
	}
	switch resp.StatusCode {
	case http.StatusUnauthorized:
		return codedError("downloading file", codeDownloadUnauthorized, errors.New(resp.Status))
	case http.StatusNotFound:
		return codedError("downloading file", codeDownloadNotFound, errors.New(resp.Status))
	default:
		return codedError("downloading file", codeDownloadHTTPFailed, errors.New(resp.Status))
	}
}

func sanitizeDownloadError(err error) error {
	var urlErr *url.Error
	if errors.As(err, &urlErr) && urlErr.Err != nil {
		return urlErr.Err
	}
	return err
}
