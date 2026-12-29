//go:build !android && !server && !gtk3

package main

import (
	"slices"
	"testing"

	"github.com/ebitengine/purego"
)

func TestAPaneIsDrawnInPartsWithoutItsHoles(t *testing.T) {
	for name, c := range map[string]struct{ holes, parts []gskRect }{
		"no hole":               {nil, []gskRect{{0, 0, 100, 50}}},
		"a toast in the corner": {[]gskRect{{70, 40, 40, 20}}, []gskRect{{0, 0, 100, 40}, {0, 40, 70, 10}}},
		"two that overlap":      {[]gskRect{{40, 10, 20, 10}, {10, 10, 40, 10}}, []gskRect{{0, 0, 100, 10}, {0, 10, 10, 10}, {60, 10, 40, 10}, {0, 20, 100, 30}}},
	} {
		if got := partsWithout(100, 50, c.holes); !slices.Equal(got, c.parts) {
			t.Errorf("%s: got %v, want %v", name, got, c.parts)
		}
	}
}

// What GTK and WebKitGTK have on this machine, which the compiler can't check.
func TestThisMachineHasWhatViewsNeed(t *testing.T) {
	if _, err := purego.Dlopen("libwebkitgtk-6.0.so.4", purego.RTLD_LAZY); err != nil {
		t.Skip("no WebKitGTK on this machine")
	}
	if err := loadLinuxViews(); err != nil {
		t.Fatal(err)
	}
	if _, err := paneClass(); err != nil {
		t.Fatal(err)
	}
}
