package main

import "testing"

func TestVimDefault(t *testing.T) {
	t.Run("should leave Vim mode off in a fresh config", func(t *testing.T) {
		if loadConfigApp(t, t.TempDir()).GetMarasiConfig().VimEnabled {
			t.Fatalf("wanted: Vim mode off by default\ngot: on")
		}
	})

	t.Run("should keep Vim mode on when a saved config turned it on", func(t *testing.T) {
		dir := t.TempDir()
		writeAppConfig(t, dir, "first_run: false\nvim_enabled: true\n")
		if !loadConfigApp(t, dir).GetMarasiConfig().VimEnabled {
			t.Fatalf("wanted: saved Vim mode kept\ngot: off")
		}
	})
}
