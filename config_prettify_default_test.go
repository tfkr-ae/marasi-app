package main

import "testing"

func TestPrettifyDefault(t *testing.T) {
	t.Run("should be on in a new config", func(t *testing.T) {
		if !loadConfigApp(t, t.TempDir()).GetMarasiConfig().Prettify {
			t.Fatal("wanted: Prettify on\ngot: off")
		}
	})

	t.Run("should be on when upgrading a config without it", func(t *testing.T) {
		dir := t.TempDir()
		writeAppConfig(t, dir, "first_run: false\nwrap_mode: auto\n")
		if !loadConfigApp(t, dir).GetMarasiConfig().Prettify {
			t.Fatal("wanted: Prettify on\ngot: off")
		}
	})

	t.Run("should stay off across restarts once turned off", func(t *testing.T) {
		dir := t.TempDir()
		cfg, err := loadConfigApp(t, dir).ToggleFlag("prettify")
		if err != nil {
			t.Fatalf("toggling prettify: %v", err)
		}
		if cfg.Prettify {
			t.Fatal("wanted: Prettify off\ngot: on")
		}
		if loadConfigApp(t, dir).GetMarasiConfig().Prettify {
			t.Fatal("wanted after restart: Prettify off\ngot: on")
		}
	})
}
