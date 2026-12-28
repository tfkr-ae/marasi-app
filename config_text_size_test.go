package main

import (
	"strconv"
	"testing"
)

func TestDisplayFlags(t *testing.T) {
	cases := []struct {
		key, initial, def, set string
		get                    func(*Config) string
	}{
		{"text_size", "syntax_mode: enabled\nwrap_mode: auto\n", "default", "large", func(c *Config) string { return c.TextSize }},
		{"wrap_mode", "syntax_mode: enabled\nvim_enabled: false\n", "auto", "enabled", func(c *Config) string { return c.WrapMode }},
		{"ios_extension_interfaces", "syntax_mode: enabled\n", "false", "true", func(c *Config) string { return strconv.FormatBool(c.IOSExtensionInterfaces) }},
	}
	for _, tc := range cases {
		t.Run(tc.key+"/defaults when upgrading a config without it", func(t *testing.T) {
			dir := t.TempDir()
			writeAppConfig(t, dir, tc.initial)

			app := loadConfigApp(t, dir)

			if got := tc.get(app.GetMarasiConfig()); got != tc.def {
				t.Fatalf("wanted: %s\ngot: %q", tc.def, got)
			}
		})

		t.Run(tc.key+"/keeps a set value across restarts", func(t *testing.T) {
			dir := t.TempDir()
			app := loadConfigApp(t, dir)

			cfg, err := app.SetFlag(tc.key, tc.set)
			if err != nil {
				t.Fatalf("setting %s: %v", tc.key, err)
			}
			if got := tc.get(cfg); got != tc.set {
				t.Fatalf("wanted: %s\ngot: %q", tc.set, got)
			}

			if got := tc.get(loadConfigApp(t, dir).GetMarasiConfig()); got != tc.set {
				t.Fatalf("wanted after restart: %s\ngot: %q", tc.set, got)
			}
		})
	}
}
