package main

import (
	"slices"
	"strings"
	"testing"
)

func TestHiddenHeadersDefaultsAndPersistence(t *testing.T) {
	dir := t.TempDir()
	app := loadConfigApp(t, dir)

	got := app.GetHiddenHeadersConfig()
	if !got.Enabled {
		t.Fatalf("expected hidden headers enabled by default")
	}
	assertStrings(t, seededHiddenHeaders, got.Headers)
	if strings.Contains(readAppConfig(t, dir), hiddenHeadersConfigKey) {
		t.Fatalf("expected %s to be omitted from config while at defaults", hiddenHeadersConfigKey)
	}

	updated, err := app.SetDefaultHiddenHeaders([]string{"Sec-Fetch-*", "ETag:", "etag", "X-Custom-Noise"})
	if err != nil {
		t.Fatalf("setting default hidden headers: %v", err)
	}
	assertStrings(t, []string{"sec-fetch-*", "etag", "x-custom-noise"}, updated.Headers)
	if !updated.Enabled {
		t.Fatalf("expected enabled to remain true")
	}

	reloaded := loadConfigApp(t, dir).GetHiddenHeadersConfig()
	assertStrings(t, []string{"sec-fetch-*", "etag", "x-custom-noise"}, reloaded.Headers)
	if !reloaded.Enabled {
		t.Fatalf("expected reloaded enabled to remain true")
	}

	toggled, err := app.SetHiddenHeadersEnabled(false)
	if err != nil {
		t.Fatalf("disabling hidden headers: %v", err)
	}
	if toggled.Enabled {
		t.Fatalf("expected enabled to be false")
	}
	if loadConfigApp(t, dir).GetHiddenHeadersConfig().Enabled {
		t.Fatalf("expected disabled state to persist")
	}

	reset, err := app.ResetDefaultHiddenHeaders()
	if err != nil {
		t.Fatalf("resetting default hidden headers: %v", err)
	}
	assertStrings(t, seededHiddenHeaders, reset.Headers)
	if reset.Enabled {
		t.Fatalf("expected reset to preserve enabled=false")
	}

	// Returning enabled to true while headers are at defaults omits the YAML section again.
	if _, err := app.SetHiddenHeadersEnabled(true); err != nil {
		t.Fatalf("re-enabling hidden headers: %v", err)
	}
	if strings.Contains(readAppConfig(t, dir), hiddenHeadersConfigKey) {
		t.Fatalf("expected %s to be removed once back at defaults", hiddenHeadersConfigKey)
	}
}

func TestHiddenHeadersValidation(t *testing.T) {
	dir := t.TempDir()
	app := loadConfigApp(t, dir)

	for _, bad := range []string{"", "   ", "*", ":*", "x-*-foo", "bad header", "foo/bar"} {
		if _, err := app.SetDefaultHiddenHeaders([]string{bad}); err == nil {
			t.Fatalf("expected %q to be rejected", bad)
		}
	}

	// Empty list is valid and persists as explicit empty list.
	empty, err := app.SetDefaultHiddenHeaders([]string{})
	if err != nil {
		t.Fatalf("clearing hidden headers: %v", err)
	}
	if len(empty.Headers) != 0 {
		t.Fatalf("expected empty list, got %v", empty.Headers)
	}
	reloaded := loadConfigApp(t, dir).GetHiddenHeadersConfig()
	if len(reloaded.Headers) != 0 {
		t.Fatalf("expected empty list after reload, got %v", reloaded.Headers)
	}

	// HTTP/2 pseudo-header rules are accepted.
	h2, err := app.SetDefaultHiddenHeaders([]string{":authority", ":sec-*"})
	if err != nil {
		t.Fatalf("expected pseudo-header rules to be accepted: %v", err)
	}
	assertStrings(t, []string{":authority", ":sec-*"}, h2.Headers)
}

func TestHiddenHeadersUnreadableConfigFallsBackAndLeavesDiskUntouched(t *testing.T) {
	for name, yamlText := range map[string]string{
		"not a mapping":  "hidden_headers: nope\n",
		"bad enabled":    "hidden_headers:\n  enabled: maybe\n",
		"bad list":       "hidden_headers:\n  headers: nope\n",
		"invalid header": "hidden_headers:\n  headers: [\"bad header\"]\n",
	} {
		t.Run(name, func(t *testing.T) {
			dir := t.TempDir()
			writeAppConfig(t, dir, yamlText)
			got := loadConfigApp(t, dir).GetHiddenHeadersConfig()
			if !got.Enabled || !slices.Equal(got.Headers, seededHiddenHeaders) {
				t.Fatalf("expected fallback defaults, got %+v", got)
			}
			if !strings.Contains(readAppConfig(t, dir), strings.TrimSpace(yamlText)) {
				t.Fatalf("expected malformed section left untouched on disk")
			}
		})
	}
}

func TestSeededHiddenHeadersExcludeSecurityHeaders(t *testing.T) {
	for _, mustKeep := range []string{
		"host", "cookie", "set-cookie", "authorization", "origin", "referer",
		"content-type", "location", "content-security-policy", "x-forwarded-for",
		"access-control-allow-origin", "server", "x-powered-by",
	} {
		if slices.Contains(seededHiddenHeaders, mustKeep) {
			t.Fatalf("security-relevant header %q should not be in seededHiddenHeaders", mustKeep)
		}
	}
}
