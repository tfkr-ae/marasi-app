package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestDownloadFileAsStreamsWithProgressAndAtomicCommit(t *testing.T) {
	payload := bytes.Repeat([]byte("marasi-export-block-0123456789abcdef"), 64*1024) // ~2.3 MiB
	wantSum := sha256.Sum256(payload)

	var gotAuth, gotToken string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotAuth = r.Header.Get("Authorization")
		gotToken = r.Header.Get("X-Marasi-Project-Token")
		w.Header().Set("Content-Type", "application/octet-stream")
		w.Header().Set("Content-Length", strconv.Itoa(len(payload)))
		w.WriteHeader(http.StatusOK)
		// Stream in chunks so progress events fire.
		for offset := 0; offset < len(payload); offset += 128 * 1024 {
			end := min(offset+128*1024, len(payload))
			_, _ = w.Write(payload[offset:end])
			if f, ok := w.(http.Flusher); ok {
				f.Flush()
			}
		}
	}))
	defer server.Close()

	app := newTestApp(t)
	events := &recordedEvents{}
	app.emitEvent = events.emit
	app.downloads.progressInterval = time.Nanosecond

	destDir := t.TempDir()
	destPath := filepath.Join(destDir, "acme.marasi")
	var asked saveDialogOptions
	app.saveFileDialog = func(opts saveDialogOptions) (string, error) {
		asked = opts
		return destPath, nil
	}

	saved, err := app.DownloadFileAs(context.Background(), DownloadRequest{
		TransferID:    "tx-1",
		Title:         "Export Project",
		DefaultName:   "../../acme.marasi",
		FilterName:    "Marasi Project (*.marasi)",
		FilterPattern: "*.marasi",
		URL:           server.URL + "/project/export",
		Password:      "top-secret-password",
		Headers:       map[string]string{"X-Marasi-Project-Token": "run.42"},
	})
	if err != nil {
		t.Fatalf("DownloadFileAs failed: %v", err)
	}
	if saved != destPath {
		t.Fatalf("wanted saved path %q, got %q", destPath, saved)
	}
	if gotAuth != "Bearer top-secret-password" {
		t.Fatalf("wanted Bearer auth, got %q", gotAuth)
	}
	if gotToken != "run.42" {
		t.Fatalf("wanted X-Marasi-Project-Token run.42, got %q", gotToken)
	}
	if asked.DefaultFilename != "acme.marasi" || asked.Title != "Export Project" {
		t.Fatalf("unexpected dialog options: %+v", asked)
	}

	written, err := os.ReadFile(destPath)
	if err != nil {
		t.Fatalf("reading exported file: %v", err)
	}
	if sha256.Sum256(written) != wantSum {
		t.Fatalf("exported file hash mismatch (len %d vs %d)", len(written), len(payload))
	}

	// No temporary files left behind in destination directory.
	entries, err := os.ReadDir(destDir)
	if err != nil {
		t.Fatalf("reading destDir: %v", err)
	}
	if len(entries) != 1 || entries[0].Name() != "acme.marasi" {
		t.Fatalf("wanted only acme.marasi in %s, got %v", destDir, entries)
	}

	// Progress events went connecting -> downloading -> final total.
	var progresses []DownloadProgress
	events.mu.Lock()
	for i, name := range events.names {
		if name == fileDownloadProgressEvent && len(events.data[i]) == 1 {
			if p, ok := events.data[i][0].(DownloadProgress); ok {
				progresses = append(progresses, p)
			}
		}
	}
	events.mu.Unlock()
	if len(progresses) < 3 {
		t.Fatalf("wanted at least 3 progress events, got %d (%+v)", len(progresses), progresses)
	}
	if progresses[0].Phase != "connecting" {
		t.Fatalf("wanted first progress phase connecting, got %+v", progresses[0])
	}
	last := progresses[len(progresses)-1]
	if last.Phase != "downloading" || last.Received != int64(len(payload)) || last.Total != int64(len(payload)) {
		t.Fatalf("wanted final progress %d/%d, got %+v", len(payload), len(payload), last)
	}
}

func TestDownloadFileAsDialogCancelDoesNothing(t *testing.T) {
	hit := false
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hit = true
		w.WriteHeader(http.StatusOK)
	}))
	defer server.Close()

	app := newTestApp(t)
	app.saveFileDialog = func(saveDialogOptions) (string, error) { return "", nil }

	saved, err := app.DownloadFileAs(context.Background(), DownloadRequest{
		TransferID:  "tx-cancel-dialog",
		DefaultName: "acme.marasi",
		URL:         server.URL + "/project/export",
	})
	if err != nil || saved != "" || hit {
		t.Fatalf("wanted quiet cancel without network call, got saved=%q err=%v hit=%v", saved, err, hit)
	}
}

func TestDownloadFileAsCancelMidStreamLeavesNoPartialFile(t *testing.T) {
	firstChunkSent := make(chan struct{})
	releaseServer := make(chan struct{})
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Length", "10485760")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(bytes.Repeat([]byte("A"), 64*1024))
		if f, ok := w.(http.Flusher); ok {
			f.Flush()
		}
		close(firstChunkSent)
		select {
		case <-r.Context().Done():
		case <-releaseServer:
		}
	}))
	defer func() {
		close(releaseServer)
		server.Close()
	}()

	app := newTestApp(t)
	destDir := t.TempDir()
	destPath := filepath.Join(destDir, "cancelled.marasi")
	app.saveFileDialog = func(saveDialogOptions) (string, error) { return destPath, nil }

	done := make(chan error, 1)
	go func() {
		_, err := app.DownloadFileAs(context.Background(), DownloadRequest{
			TransferID:  "tx-mid-cancel",
			DefaultName: "cancelled.marasi",
			URL:         server.URL + "/project/export",
		})
		done <- err
	}()

	<-firstChunkSent
	// Wait briefly until the client has written bytes to the temp file.
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		entries, _ := os.ReadDir(destDir)
		if len(entries) > 0 {
			break
		}
		time.Sleep(5 * time.Millisecond)
	}

	app.CancelDownload("tx-mid-cancel")

	err := <-done
	if err == nil || !strings.Contains(err.Error(), codeDownloadCancelled) {
		t.Fatalf("wanted %s error, got %v", codeDownloadCancelled, err)
	}

	entries, err := os.ReadDir(destDir)
	if err != nil {
		t.Fatalf("reading destDir: %v", err)
	}
	if len(entries) != 0 {
		t.Fatalf("wanted no partial or temp files left in %s, got %v", destDir, entries)
	}
}

func TestDownloadFileAsMidStreamDropLeavesNoPartialFileAndPreservesExisting(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hj, ok := w.(http.Hijacker)
		if !ok {
			t.Error("response writer does not support hijacking")
			return
		}
		conn, buf, err := hj.Hijack()
		if err != nil {
			return
		}
		defer conn.Close()
		_, _ = buf.WriteString("HTTP/1.1 200 OK\r\nContent-Type: application/octet-stream\r\nContent-Length: 1000000\r\n\r\n")
		_, _ = buf.Write(bytes.Repeat([]byte("partial"), 1024))
		_ = buf.Flush()
		// Close abruptly before Content-Length bytes are sent.
	}))
	defer server.Close()

	app := newTestApp(t)
	destDir := t.TempDir()
	destPath := filepath.Join(destDir, "existing.marasi")
	original := []byte("original-good-file")
	if err := os.WriteFile(destPath, original, 0o600); err != nil {
		t.Fatal(err)
	}
	app.saveFileDialog = func(saveDialogOptions) (string, error) { return destPath, nil }

	_, err := app.DownloadFileAs(context.Background(), DownloadRequest{
		TransferID:  "tx-drop",
		DefaultName: "existing.marasi",
		URL:         server.URL + "/project/export",
	})
	if err == nil || !strings.Contains(err.Error(), codeDownloadInterrupted) {
		t.Fatalf("wanted %s error, got %v", codeDownloadInterrupted, err)
	}

	// Existing file untouched and no temp file left behind.
	got, err := os.ReadFile(destPath)
	if err != nil || !bytes.Equal(got, original) {
		t.Fatalf("wanted existing file preserved, got %q (%v)", got, err)
	}
	entries, err := os.ReadDir(destDir)
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 1 || entries[0].Name() != "existing.marasi" {
		t.Fatalf("wanted no temp files left, got %v", entries)
	}
}

func TestDownloadFileAsIdleTimeoutCleansUpTempFile(t *testing.T) {
	release := make(chan struct{})
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Length", "100000")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("chunk"))
		if f, ok := w.(http.Flusher); ok {
			f.Flush()
		}
		select {
		case <-r.Context().Done():
		case <-release:
		}
	}))
	defer func() {
		close(release)
		server.Close()
	}()

	app := newTestApp(t)
	app.downloads.idleTimeout = 40 * time.Millisecond
	destDir := t.TempDir()
	destPath := filepath.Join(destDir, "stalled.marasi")
	app.saveFileDialog = func(saveDialogOptions) (string, error) { return destPath, nil }

	_, err := app.DownloadFileAs(context.Background(), DownloadRequest{
		TransferID:  "tx-idle",
		DefaultName: "stalled.marasi",
		URL:         server.URL + "/project/export",
	})
	if err == nil || !strings.Contains(err.Error(), codeDownloadInterrupted) {
		t.Fatalf("wanted %s error on idle timeout, got %v", codeDownloadInterrupted, err)
	}
	entries, err := os.ReadDir(destDir)
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 0 {
		t.Fatalf("wanted no files left after idle timeout, got %v", entries)
	}
}

func TestDownloadFileAsHTTPErrorsDoNotWriteOrLeakPassword(t *testing.T) {
	for _, tc := range []struct {
		name     string
		status   int
		body     string
		wantCode string
	}{
		{"project_changed", http.StatusConflict, `{"error":"project_changed","message":"another project is open"}`, "project_changed"},
		{"unauthorized", http.StatusUnauthorized, "", codeDownloadUnauthorized},
		{"not_found", http.StatusNotFound, "", codeDownloadNotFound},
		{"server_error", http.StatusInternalServerError, "boom", codeDownloadHTTPFailed},
	} {
		t.Run(tc.name, func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				w.WriteHeader(tc.status)
				_, _ = io.WriteString(w, tc.body)
			}))
			defer server.Close()

			app := newTestApp(t)
			destDir := t.TempDir()
			app.saveFileDialog = func(saveDialogOptions) (string, error) {
				return filepath.Join(destDir, "out.marasi"), nil
			}
			secret := "super-secret-token-xyz"
			_, err := app.DownloadFileAs(context.Background(), DownloadRequest{
				TransferID:  "tx-" + tc.name,
				DefaultName: "out.marasi",
				URL:         server.URL + "/project/export",
				Password:    secret,
			})
			if err == nil || !strings.Contains(err.Error(), tc.wantCode) {
				t.Fatalf("wanted code %q, got %v", tc.wantCode, err)
			}
			if strings.Contains(err.Error(), secret) {
				t.Fatalf("error leaked password: %v", err)
			}
			entries, _ := os.ReadDir(destDir)
			if len(entries) != 0 {
				t.Fatalf("wanted no file written on HTTP %d, got %v", tc.status, entries)
			}
		})
	}
}

func TestDownloadFileAsMobileShareStreamAndFailureCleanup(t *testing.T) {
	t.Run("success stages and invokes share", func(t *testing.T) {
		payload := []byte("SQLite format 3\x00mobile-export")
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Length", strconv.Itoa(len(payload)))
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write(payload)
		}))
		defer server.Close()

		app := newTestApp(t)
		events := &recordedEvents{}
		app.emitEvent = events.emit

		stageDir := t.TempDir()
		finalPath := filepath.Join(stageDir, "demo.marasi")
		var sharedBytes []byte
		cleaned := false
		app.prepareShare = func(name string) (*shareFileTarget, error) {
			if name != "demo.marasi" {
				t.Fatalf("wanted base name demo.marasi, got %q", name)
			}
			return &shareFileTarget{
				dir:       stageDir,
				finalPath: finalPath,
				cleanup:   func() { cleaned = true },
				share: func() (string, error) {
					var err error
					sharedBytes, err = os.ReadFile(finalPath)
					return name, err
				},
			}, nil
		}

		got, err := app.DownloadFileAs(context.Background(), DownloadRequest{
			TransferID:  "tx-mobile-ok",
			DefaultName: "demo.marasi",
			URL:         server.URL + "/project/export",
		})
		if err != nil || got != "demo.marasi" {
			t.Fatalf("wanted demo.marasi shared, got %q (%v)", got, err)
		}
		if !bytes.Equal(sharedBytes, payload) {
			t.Fatalf("shared bytes mismatch: got %q", sharedBytes)
		}
		if cleaned {
			t.Fatal("wanted cleanup skipped once share() took ownership")
		}
		// Verify a "sharing" phase event was emitted.
		sawSharing := false
		events.mu.Lock()
		for i, name := range events.names {
			if name == fileDownloadProgressEvent && len(events.data[i]) == 1 {
				if p, ok := events.data[i][0].(DownloadProgress); ok && p.Phase == "sharing" {
					sawSharing = true
				}
			}
		}
		events.mu.Unlock()
		if !sawSharing {
			t.Fatal("wanted a sharing progress phase on mobile")
		}
	})

	t.Run("failure runs cleanup and never invokes share", func(t *testing.T) {
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.WriteHeader(http.StatusInternalServerError)
		}))
		defer server.Close()

		app := newTestApp(t)
		stageDir := filepath.Join(t.TempDir(), "stage")
		if err := os.MkdirAll(stageDir, 0o700); err != nil {
			t.Fatal(err)
		}
		cleaned := false
		shared := false
		app.prepareShare = func(name string) (*shareFileTarget, error) {
			return &shareFileTarget{
				dir:       stageDir,
				finalPath: filepath.Join(stageDir, name),
				cleanup: func() {
					cleaned = true
					_ = os.RemoveAll(stageDir)
				},
				share: func() (string, error) {
					shared = true
					return name, nil
				},
			}, nil
		}

		_, err := app.DownloadFileAs(context.Background(), DownloadRequest{
			TransferID:  "tx-mobile-fail",
			DefaultName: "demo.marasi",
			URL:         server.URL + "/project/export",
		})
		if err == nil {
			t.Fatal("wanted error on HTTP 500")
		}
		if shared || !cleaned {
			t.Fatalf("wanted shared=false cleaned=true, got shared=%v cleaned=%v", shared, cleaned)
		}
		if _, statErr := os.Stat(stageDir); !errors.Is(statErr, os.ErrNotExist) {
			t.Fatalf("wanted stageDir removed, stat err: %v", statErr)
		}
	})
}

func TestDownloadFileAsWindowCloseCancelsActiveDownload(t *testing.T) {
	started := make(chan struct{})
	release := make(chan struct{})
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Length", "100000")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("head"))
		if f, ok := w.(http.Flusher); ok {
			f.Flush()
		}
		close(started)
		select {
		case <-r.Context().Done():
		case <-release:
		}
	}))
	defer func() {
		close(release)
		server.Close()
	}()

	app := newTestApp(t)
	destDir := t.TempDir()
	app.saveFileDialog = func(saveDialogOptions) (string, error) {
		return filepath.Join(destDir, "win.marasi"), nil
	}

	var wg sync.WaitGroup
	wg.Add(1)
	var downloadErr error
	go func() {
		defer wg.Done()
		_, downloadErr = app.DownloadFileAs(from(7), DownloadRequest{
			TransferID:  "tx-win-7",
			DefaultName: "win.marasi",
			URL:         server.URL + "/project/export",
		})
	}()

	<-started
	app.windowClosed(7)
	wg.Wait()

	if downloadErr == nil || !strings.Contains(downloadErr.Error(), codeDownloadCancelled) {
		t.Fatalf("wanted %s when window closed, got %v", codeDownloadCancelled, downloadErr)
	}
	entries, _ := os.ReadDir(destDir)
	if len(entries) != 0 {
		t.Fatalf("wanted no temp file left after window close, got %v", entries)
	}
}

func TestDownloadFileAsRefusesInvalidInputsBeforeDialog(t *testing.T) {
	app := newTestApp(t)
	app.saveFileDialog = func(saveDialogOptions) (string, error) {
		t.Fatal("wanted no dialog on invalid input")
		return "", nil
	}
	for _, req := range []DownloadRequest{
		{TransferID: "", URL: "http://127.0.0.1:8080/project/export"},
		{TransferID: "tx", URL: "file:///etc/passwd"},
		{TransferID: "tx", URL: "http:///no-host"},
	} {
		if _, err := app.DownloadFileAs(context.Background(), req); err == nil {
			t.Fatalf("wanted refusal for %+v", req)
		}
	}
}
