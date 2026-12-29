package main

import (
	"os"
	"path/filepath"
	"slices"
	"testing"
)

func TestOpenLinkOpensOnlyWebAddresses(t *testing.T) {
	app := newTestApp(t)
	var opened []string
	app.openAddress = func(address string) error {
		opened = append(opened, address)
		return nil
	}

	// As written: a server can tell ";" from "%3B".
	web := []string{"https://example.com/a;v=1?q=$x|y#top", "http://127.0.0.1:8080/", "HTTPS://example.com/"}
	for _, address := range web {
		if err := app.OpenLink(address); err != nil {
			t.Errorf("wanted %q opened, got %v", address, err)
		}
	}
	for _, address := range []string{"", "-a Calculator", "/etc/passwd", "//example.com", "https://", "https:example.com", "file:///etc/passwd", "javascript:alert(1)", "vscode://x/y", "mailto:a@example.com", "https://example.com/\nx", "https://example.com/ x"} {
		if err := app.OpenLink(address); err == nil {
			t.Errorf("wanted %q refused", address)
		}
	}
	if !slices.Equal(opened, web) {
		t.Fatalf("wanted only the web addresses opened, got %q", opened)
	}
}

// The end-to-end checks read what a server build would have done.
func TestServerBuildLogsWhatLeavesTheApp(t *testing.T) {
	app := newTestApp(t)
	log := filepath.Join(t.TempDir(), "outside.jsonl")
	app.logOutside(log)

	if err := app.OpenLink("https://example.com/"); err != nil {
		t.Fatal(err)
	}
	if err := app.CopyText("a \"b\"\n"); err != nil {
		t.Fatal(err)
	}
	if saved, err := app.SaveFileAs("Save", "../a.txt", "", "", "eA=="); err != nil || saved != "a.txt" {
		t.Fatalf("wanted a.txt saved, got %q %v", saved, err)
	}
	got, err := os.ReadFile(log)
	want := `{"did":"open","what":"https://example.com/"}
{"did":"copy","what":"a \"b\"\n"}
{"did":"save","what":"a.txt","content":"eA=="}
`
	if err != nil || string(got) != want {
		t.Fatalf("wanted\n%s, got\n%s (%v)", want, got, err)
	}
}
