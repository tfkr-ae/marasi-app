package main

import (
	"encoding/base64"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestOpenFileReadsChosenFileAndReturnsBaseNameOnly(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "rules.json")
	want := []byte(`{"enabled":true,"note":"é"}`)
	if err := os.WriteFile(path, want, 0600); err != nil {
		t.Fatalf("write temp file: %v", err)
	}

	app := &App{}
	var asked openDialogOptions
	app.openFileDialog = func(options openDialogOptions) (string, error) {
		asked = options
		return path, nil
	}

	got, err := app.OpenFile("Import Rules", []string{".json", "*.pem", "../bad"}, 1024)
	if err != nil {
		t.Fatalf("OpenFile: %v", err)
	}
	if got == nil {
		t.Fatal("wanted an OpenedFile, got nil")
	}
	if got.Name != "rules.json" {
		t.Fatalf("Name = %q, want %q", got.Name, "rules.json")
	}
	decoded, err := base64.StdEncoding.DecodeString(got.ContentBase64)
	if err != nil {
		t.Fatalf("decode base64: %v", err)
	}
	if string(decoded) != string(want) {
		t.Fatalf("decoded = %q, want %q", decoded, want)
	}
	if asked.Title != "Import Rules" {
		t.Fatalf("Title = %q, want %q", asked.Title, "Import Rules")
	}
	if len(asked.Filters) != 2 || asked.Filters[0].Pattern != "*.json;*.pem" || asked.Filters[1].Pattern != "*.*" {
		t.Fatalf("Filters = %+v", asked.Filters)
	}
}

func TestOpenFileReturnsNilWhenCancelled(t *testing.T) {
	app := &App{}
	app.openFileDialog = func(openDialogOptions) (string, error) { return "", nil }

	got, err := app.OpenFile("", nil, 0)
	if err != nil || got != nil {
		t.Fatalf("wanted (nil, nil), got (%+v, %v)", got, err)
	}
}

func TestOpenFileEnforcesMaxBytesAndCeiling(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "big.bin")
	if err := os.WriteFile(path, make([]byte, 20), 0600); err != nil {
		t.Fatalf("write temp file: %v", err)
	}

	app := &App{}
	app.openFileDialog = func(openDialogOptions) (string, error) { return path, nil }

	if _, err := app.OpenFile("Open", nil, 10); err == nil || !strings.Contains(err.Error(), "file_too_large") {
		t.Fatalf("wanted file_too_large error, got %v", err)
	}
	if _, err := app.OpenFile("Open", nil, maxOpenFileBytes+1); err == nil || !strings.Contains(err.Error(), "invalid_argument") {
		t.Fatalf("wanted invalid_argument above ceiling, got %v", err)
	}
	if _, err := app.OpenFile("Open", nil, -1); err == nil || !strings.Contains(err.Error(), "invalid_argument") {
		t.Fatalf("wanted invalid_argument for negative max_bytes, got %v", err)
	}
}

func TestServerOpenFileDialogStandIn(t *testing.T) {
	t.Setenv(openFileEnv, "")
	if got, err := serverOpenFileDialog(openDialogOptions{}); err != nil || got != "" {
		t.Fatalf("unset env: got (%q, %v)", got, err)
	}

	missing := filepath.Join(t.TempDir(), "absent.json")
	t.Setenv(openFileEnv, missing)
	if got, err := serverOpenFileDialog(openDialogOptions{}); err != nil || got != "" {
		t.Fatalf("missing file: got (%q, %v)", got, err)
	}

	present := filepath.Join(t.TempDir(), "present.json")
	if err := os.WriteFile(present, []byte("{}"), 0600); err != nil {
		t.Fatalf("write present file: %v", err)
	}
	t.Setenv(openFileEnv, present)
	if got, err := serverOpenFileDialog(openDialogOptions{}); err != nil || got != present {
		t.Fatalf("present file: got (%q, %v), want %q", got, err, present)
	}
}
