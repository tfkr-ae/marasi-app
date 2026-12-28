package main

import (
	"errors"
	"slices"
	"testing"
)

func TestWebViewNetworkDropsAnEarlierPagesLateMessage(t *testing.T) {
	var limit webViewLimit
	var applied []bool
	apply := func(n WebViewNetwork) error {
		applied = append(applied, n.Closed)
		return nil
	}
	for _, step := range []struct {
		name    string
		network WebViewNetwork
		wantErr bool
	}{
		{"the first page closes it", WebViewNetwork{Closed: true, Page: 10, Turn: 2}, false},
		{"its own earlier message", WebViewNetwork{Page: 10, Turn: 1}, true},
		{"the next page starts afresh", WebViewNetwork{Page: 20, Turn: 1}, false},
		{"and closes it", WebViewNetwork{Closed: true, Page: 20, Turn: 2}, false},
		{"the first page's last message", WebViewNetwork{Page: 10, Turn: 3}, true},
	} {
		if err := limit.set(step.network, apply); (err != nil) != step.wantErr {
			t.Errorf("%s: error %v, want one: %v", step.name, err, step.wantErr)
		}
	}
	if want := []bool{true, false, true}; !slices.Equal(applied, want) {
		t.Errorf("applied closed = %v, want %v", applied, want)
	}
	if err := limit.set(WebViewNetwork{Page: 30, Turn: 1}, func(WebViewNetwork) error { return errors.New("no") }); err == nil {
		t.Error("a web view that refuses says nothing")
	}
}
