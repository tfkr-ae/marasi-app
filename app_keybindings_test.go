package main

import (
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"testing"

	"go.yaml.in/yaml/v3"
)

func TestAppKeybindings(t *testing.T) {
	t.Run("should create an editable default profile when upgrading without a keybindings section", func(t *testing.T) {
		dir := t.TempDir()
		writeAppConfig(t, dir, "default_address: 10.0.0.1\ndefault_port: \"9090\"\nfirst_run: false\nsyntax_mode: dark\nvim_enabled: false\n")

		app := loadConfigApp(t, dir)

		state := app.GetKeybindings()
		if state.Problem != "" {
			t.Fatalf("wanted: no problem\ngot: %q", state.Problem)
		}
		want := KeybindingConfig{
			Version:       1,
			ActiveProfile: "default",
			Profiles: []KeybindingProfile{{
				ID:           "default",
				Name:         "Default",
				Overrides:    map[string][]KeybindingOverride{"macos": {}, "windows-linux": {}},
				KnownActions: []string{},
			}},
		}
		if !reflect.DeepEqual(state.Config, want) {
			t.Fatalf("wanted: %+v\ngot: %+v", want, state.Config)
		}
		cfg := app.GetMarasiConfig()
		if cfg.DefaultAddress != "10.0.0.1" || cfg.DefaultPort != "9090" || cfg.FirstRun || cfg.VimEnabled || cfg.SyntaxMode != "dark" {
			t.Fatalf("wanted: unrelated preferences kept\ngot: %+v", cfg)
		}

		restarted := loadConfigApp(t, dir)
		if got := restarted.GetKeybindings(); !reflect.DeepEqual(got.Config, want) {
			t.Fatalf("wanted after restart: %+v\ngot: %+v", want, got.Config)
		}
		if got := restarted.GetMarasiConfig(); got.DefaultAddress != "10.0.0.1" || got.VimEnabled {
			t.Fatalf("wanted: unrelated preferences kept after restart\ngot: %+v", got)
		}
	})

	t.Run("should keep saved profiles, both variants, unbinding and dormant overrides across restarts and flag writes", func(t *testing.T) {
		dir := t.TempDir()
		app := loadConfigApp(t, dir)
		want := KeybindingConfig{
			Version:       1,
			ActiveProfile: "vim-ish",
			Profiles: []KeybindingProfile{
				{ID: "default", Name: "Default", Overrides: map[string][]KeybindingOverride{"macos": {}, "windows-linux": {}}, KnownActions: testKnownActions()},
				{ID: "vim-ish", Name: "Vim-ish", KnownActions: testKnownActions(), Overrides: map[string][]KeybindingOverride{
					"macos": {
						{Action: "global.go-home", Keys: []string{"meta+h", "meta+shift+h"}},
						{Action: "global.go-ledger", Keys: []string{}},
						{Action: "extension.gone.do-thing", Keys: []string{"meta+alt+9"}},
					},
					"windows-linux": {
						{Action: "global.go-home", Keys: []string{"ctrl+h"}},
					},
				}},
			},
		}

		saved, err := app.SaveKeybindings(want, testKeybindingCatalog())
		if err != nil {
			t.Fatalf("saving keybindings: %v", err)
		}
		if !reflect.DeepEqual(saved.Config, want) {
			t.Fatalf("wanted: %+v\ngot: %+v", want, saved.Config)
		}
		if _, err := app.ToggleFlag("vim_enabled"); err != nil {
			t.Fatalf("toggling vim: %v", err)
		}
		if _, err := app.SetFlag("default_port", "9999"); err != nil {
			t.Fatalf("setting port: %v", err)
		}

		restarted := loadConfigApp(t, dir)
		got := restarted.GetKeybindings()
		if got.Problem != "" || !reflect.DeepEqual(got.Config, want) {
			t.Fatalf("wanted after restart: %+v\ngot: %+v (problem %q)", want, got.Config, got.Problem)
		}
		if cfg := restarted.GetMarasiConfig(); !cfg.VimEnabled || cfg.DefaultPort != "9999" {
			t.Fatalf("wanted: flag writes kept\ngot: %+v", cfg)
		}
	})

	t.Run("should persist profile creation, duplication, rename, activation and deletion with stable ids", func(t *testing.T) {
		dir := t.TempDir()
		app := loadConfigApp(t, dir)
		emptyVariants := func() map[string][]KeybindingOverride {
			return map[string][]KeybindingOverride{"macos": {}, "windows-linux": {}}
		}
		work := KeybindingProfile{ID: "work", Name: "Work", KnownActions: testKnownActions(), Overrides: map[string][]KeybindingOverride{
			"macos":         {{Action: "global.go-home", Keys: []string{"meta+1", "meta+h"}}, {Action: "extension.gone.do-thing", Keys: []string{"meta+alt+9"}}},
			"windows-linux": {{Action: "global.go-ledger", Keys: []string{}}},
		}}
		first := KeybindingConfig{Version: 1, ActiveProfile: "default", Profiles: []KeybindingProfile{
			{ID: "default", Name: "Default", Overrides: emptyVariants(), KnownActions: testKnownActions()},
			work,
			{ID: "scratch", Name: "Scratch", Overrides: emptyVariants(), KnownActions: testKnownActions()},
		}}
		if _, err := app.SaveKeybindings(first, testKeybindingCatalog()); err != nil {
			t.Fatalf("saving the created profiles: %v", err)
		}

		// One draft: rename work, duplicate it, activate the copy, delete scratch.
		copied := work
		copied.ID, copied.Name = "work-copy", "Work Copy"
		renamed := work
		renamed.Name = "Client Work"
		second := KeybindingConfig{Version: 1, ActiveProfile: "work-copy", Profiles: []KeybindingProfile{first.Profiles[0], renamed, copied}}
		if _, err := app.SaveKeybindings(second, testKeybindingCatalog()); err != nil {
			t.Fatalf("saving the profile changes: %v", err)
		}

		got := loadConfigApp(t, dir).GetKeybindings()
		if got.Problem != "" || !reflect.DeepEqual(got.Config, second) {
			t.Fatalf("wanted after restart: %+v\ngot: %+v (problem %q)", second, got.Config, got.Problem)
		}
		if strings.Contains(readAppConfig(t, dir), "scratch") {
			t.Fatalf("wanted: the deleted profile gone from disk\ngot:\n%s", readAppConfig(t, dir))
		}
	})

	t.Run("should reject invalid updates and leave disk and live config unchanged", func(t *testing.T) {
		withOverrides := func(platform string, overrides ...KeybindingOverride) KeybindingConfig {
			config := knownKeybindings()
			config.Profiles[0].Overrides[platform] = overrides
			return config
		}
		cases := map[string]KeybindingConfig{
			"menu opening unbound on macOS": withOverrides("macos",
				KeybindingOverride{Action: "global.open-menu", Keys: []string{}}),
			"menu opening shadowed by a page action on Windows/Linux": withOverrides("windows-linux",
				KeybindingOverride{Action: "ledger.drawer-open.close", Keys: []string{"ctrl+k"}}),
			"same-context duplicate with an inherited default": withOverrides("macos",
				KeybindingOverride{Action: "global.go-home", Keys: []string{"meta+2"}}),
			"same-context duplicate written in another notation": withOverrides("macos",
				KeybindingOverride{Action: "global.go-home", Keys: []string{"meta+j"}},
				KeybindingOverride{Action: "global.go-ledger", Keys: []string{"Meta+J"}}),
			"reserved dialog key (Escape)": withOverrides("macos",
				KeybindingOverride{Action: "global.go-home", Keys: []string{"escape"}}),
			"reserved dialog key (Shift+Tab)": withOverrides("windows-linux",
				KeybindingOverride{Action: "global.go-home", Keys: []string{"shift+tab"}}),
			"duplicate across overlapping contexts": withOverrides("macos",
				KeybindingOverride{Action: "ledger.drawer-open.websocket.stream", Keys: []string{"meta+e"}}),
			"unknown platform variant": withOverrides("linux"),
			"unparseable binding": withOverrides("macos",
				KeybindingOverride{Action: "global.go-home", Keys: []string{"meta+"}}),
			"override without a key list": withOverrides("macos",
				KeybindingOverride{Action: "global.go-home"}),
			"unsupported version": func() KeybindingConfig {
				config := factoryKeybindings()
				config.Version = 2
				return config
			}(),
			"active profile that does not exist": func() KeybindingConfig {
				config := factoryKeybindings()
				config.ActiveProfile = "missing"
				return config
			}(),
			"duplicate profile names": func() KeybindingConfig {
				config := factoryKeybindings()
				config.Profiles = append(config.Profiles, KeybindingProfile{ID: "other", Name: " default ", Overrides: map[string][]KeybindingOverride{}})
				return config
			}(),
			"empty profile name": func() KeybindingConfig {
				config := factoryKeybindings()
				config.Profiles[0].Name = "  "
				return config
			}(),
		}
		for name, update := range cases {
			t.Run(name, func(t *testing.T) {
				dir := t.TempDir()
				app := loadConfigApp(t, dir)
				before := readAppConfig(t, dir)
				live := app.GetKeybindings()

				if _, err := app.SaveKeybindings(update, testKeybindingCatalog()); err == nil {
					t.Fatalf("wanted: an error\ngot: nil")
				}
				if after := readAppConfig(t, dir); after != before {
					t.Fatalf("wanted disk unchanged:\n%s\ngot:\n%s", before, after)
				}
				if got := app.GetKeybindings(); !reflect.DeepEqual(got, live) {
					t.Fatalf("wanted live config unchanged: %+v\ngot: %+v", live, got)
				}
			})
		}
	})

	t.Run("should allow reusing a binding in mutually exclusive contexts", func(t *testing.T) {
		app := loadConfigApp(t, t.TempDir())
		config := factoryKeybindings()
		config.Profiles[0].Overrides["macos"] = []KeybindingOverride{
			{Action: "ledger.drawer-closed.open-item", Keys: []string{"meta+j"}},
			{Action: "ledger.drawer-open.close", Keys: []string{"meta+j"}},
		}
		if _, err := app.SaveKeybindings(config, testKeybindingCatalog()); err != nil {
			t.Fatalf("wanted: saved\ngot: %v", err)
		}
	})

	t.Run("should let new factory defaults inherit unless they collide with a customization", func(t *testing.T) {
		dir := t.TempDir()
		app := loadConfigApp(t, dir)
		config := knownKeybindings()
		config.Profiles[0].Overrides["macos"] = []KeybindingOverride{
			{Action: "global.go-home", Keys: []string{"meta+j"}},
			{Action: "global.open-menu", Keys: []string{"meta+m"}},
		}
		if _, err := app.SaveKeybindings(config, testKeybindingCatalog()); err != nil {
			t.Fatalf("saving with the old catalog: %v", err)
		}

		// A later release adds actions whose defaults land on the
		// customized bindings, plus one with a free default.
		updated := testKeybindingCatalog()
		updated.Actions = append(updated.Actions,
			KeybindingAction{ID: "global.go-new", Context: "global", Defaults: map[string][]string{"macos": {"meta+j"}, "windows-linux": {"ctrl+j"}}},
			KeybindingAction{ID: "ledger.drawer-open.new", Context: "ledger.drawer-open", Defaults: map[string][]string{"macos": {"meta+m"}, "windows-linux": {"ctrl+9"}}},
			KeybindingAction{ID: "global.go-free", Context: "global", Defaults: map[string][]string{"macos": {"meta+9"}, "windows-linux": {"ctrl+8"}}},
		)
		restarted := loadConfigApp(t, dir)
		state, err := resolveActiveKeybindings(restarted.GetKeybindings().Config, updated)
		if err != nil {
			t.Fatalf("resolving: %v", err)
		}
		mac := state["macos"]
		wantMac := map[string][]string{
			"global.go-home":         {"meta+j"},
			"global.open-menu":       {"meta+m"},
			"global.go-new":          {},
			"ledger.drawer-open.new": {},
			"global.go-free":         {"meta+9"},
		}
		for id, want := range wantMac {
			if !reflect.DeepEqual(mac[id], want) {
				t.Fatalf("wanted macos %s: %v\ngot: %v", id, want, mac[id])
			}
		}
		if got := state["windows-linux"]["global.go-new"]; !reflect.DeepEqual(got, []string{"ctrl+j"}) {
			t.Fatalf("wanted windows-linux global.go-new to inherit: [ctrl+j]\ngot: %v", got)
		}

		// Saving with the new catalog settles the decision: the new actions
		// become known, and the colliding ones are explicitly unbound, so a
		// later change to the customization does not rebind them.
		saved, err := restarted.SaveKeybindings(restarted.GetKeybindings().Config, updated)
		if err != nil {
			t.Fatalf("wanted: colliding new defaults left unbound, so the profile stays valid\ngot: %v", err)
		}
		profile := saved.Config.Profiles[0]
		wantOverrides := []KeybindingOverride{
			{Action: "global.go-home", Keys: []string{"meta+j"}},
			{Action: "global.open-menu", Keys: []string{"meta+m"}},
			{Action: "global.go-new", Keys: []string{}},
			{Action: "ledger.drawer-open.new", Keys: []string{}},
		}
		if !reflect.DeepEqual(profile.Overrides["macos"], wantOverrides) {
			t.Fatalf("wanted macos overrides: %+v\ngot: %+v", wantOverrides, profile.Overrides["macos"])
		}
		if len(profile.Overrides["windows-linux"]) != 0 {
			t.Fatalf("wanted: no windows-linux overrides\ngot: %+v", profile.Overrides["windows-linux"])
		}
		if !slices.Contains(profile.KnownActions, "global.go-new") || !slices.Contains(profile.KnownActions, "global.go-free") {
			t.Fatalf("wanted: new actions known\ngot: %v", profile.KnownActions)
		}

		// Once known, a duplicate is a conflict to fix, not a silent unbind.
		edited := saved.Config
		edited.Profiles[0].Overrides = map[string][]KeybindingOverride{
			"macos": append(slices.Clone(wantOverrides), KeybindingOverride{Action: "global.go-ledger", Keys: []string{"meta+9"}}),
		}
		if _, err := restarted.SaveKeybindings(edited, updated); err == nil {
			t.Fatalf("wanted: duplicate with the known global.go-free default rejected\ngot: nil")
		}
	})

	t.Run("should keep an unavailable extension's customizations through saves and restarts and apply them when it returns", func(t *testing.T) {
		// Two extensions; navigation defaults are positional (⌘⌥1, ⌘⌥2).
		withExtensions := func(names ...string) KeybindingCatalog {
			catalog := testKeybindingCatalog()
			for i, name := range names {
				catalog.Contexts = append(catalog.Contexts, KeybindingContext{ID: "extension-page." + name})
				catalog.Actions = append(catalog.Actions,
					KeybindingAction{ID: "global.open-extension." + name, Context: "global", Defaults: map[string][]string{
						"macos": {fmt.Sprintf("meta+alt+%d", i+1)}, "windows-linux": {fmt.Sprintf("ctrl+alt+%d", i+1)},
					}},
					KeybindingAction{ID: "extension." + name + ".send", Context: "extension-page." + name, Defaults: map[string][]string{
						"macos": {"meta+shift+y"}, "windows-linux": {"ctrl+shift+y"},
					}},
				)
			}
			return catalog
		}
		customized := []KeybindingOverride{
			{Action: "global.open-extension.repeater", Keys: []string{"meta+alt+8"}},
			{Action: "extension.repeater.send", Keys: []string{}},
		}

		dir := t.TempDir()
		app := loadConfigApp(t, dir)
		config := knownKeybindings()
		config.Profiles[0].Overrides["macos"] = slices.Clone(customized)
		if _, err := app.SaveKeybindings(config, withExtensions("repeater", "intruder")); err != nil {
			t.Fatalf("saving with Repeater installed: %v", err)
		}

		// Repeater is removed; an unrelated edit is saved, then the app restarts.
		missing := withExtensions("intruder")
		edited := app.GetKeybindings().Config
		edited.Profiles[0].Overrides["macos"] = append(edited.Profiles[0].Overrides["macos"],
			KeybindingOverride{Action: "global.go-home", Keys: []string{"meta+h"}})
		if _, err := app.SaveKeybindings(edited, missing); err != nil {
			t.Fatalf("saving with Repeater missing: %v", err)
		}
		restarted := loadConfigApp(t, dir)
		kept := restarted.GetKeybindings().Config.Profiles[0].Overrides["macos"]
		for _, want := range customized {
			if !slices.ContainsFunc(kept, func(o KeybindingOverride) bool { return reflect.DeepEqual(o, want) }) {
				t.Fatalf("wanted dormant override %+v kept\ngot: %+v", want, kept)
			}
		}

		// Repeater returns, after Intruder this time.
		returned := withExtensions("intruder", "repeater")
		state, err := resolveActiveKeybindings(restarted.GetKeybindings().Config, returned)
		if err != nil {
			t.Fatalf("resolving: %v", err)
		}
		want := map[string][]string{
			"global.open-extension.repeater": {"meta+alt+8"},
			"extension.repeater.send":        {},
			"global.open-extension.intruder": {"meta+alt+1"},
			"global.go-home":                 {"meta+h"},
		}
		for id, keys := range want {
			if !reflect.DeepEqual(state["macos"][id], keys) {
				t.Fatalf("wanted macos %s: %v\ngot: %v", id, keys, state["macos"][id])
			}
		}
		if _, err := restarted.SaveKeybindings(restarted.GetKeybindings().Config, returned); err != nil {
			t.Fatalf("saving after Repeater returned: %v", err)
		}
	})

	t.Run("should unbind a moved positional default that collides with a customization after a reorder", func(t *testing.T) {
		dir := t.TempDir()
		app := loadConfigApp(t, dir)
		config := knownKeybindings()
		// Saved while Alpha was second (⌘⌥2); the customization keeps it.
		alpha := KeybindingOverride{Action: "global.open-extension.alpha", Keys: []string{"meta+alt+2", "meta+alt+8"}}
		config.Profiles[0].Overrides["macos"] = []KeybindingOverride{alpha}
		if _, err := app.SaveKeybindings(config, positionalExtensionCatalog("first", "alpha", "beta")); err != nil {
			t.Fatalf("saving before the reorder: %v", err)
		}

		// Beta moves to second place, so its new default is ⌘⌥2.
		reordered := positionalExtensionCatalog("first", "beta", "alpha")
		restarted := loadConfigApp(t, dir)
		state, err := resolveActiveKeybindings(restarted.GetKeybindings().Config, reordered)
		if err != nil {
			t.Fatalf("resolving: %v", err)
		}
		want := map[string][]string{
			"global.open-extension.alpha": {"meta+alt+2", "meta+alt+8"},
			"global.open-extension.beta":  {},
			"global.open-extension.first": {"meta+alt+1"},
		}
		for id, keys := range want {
			if !reflect.DeepEqual(state["macos"][id], keys) {
				t.Fatalf("wanted macos %s: %v\ngot: %v", id, keys, state["macos"][id])
			}
		}

		saved, err := restarted.SaveKeybindings(restarted.GetKeybindings().Config, reordered)
		if err != nil {
			t.Fatalf("wanted: the moved default yields, so the profile stays valid\ngot: %v", err)
		}
		// The yield is not recorded: Beta gets ⌘⌥2 back once it is free.
		if got := saved.Config.Profiles[0].Overrides["macos"]; !reflect.DeepEqual(got, []KeybindingOverride{alpha}) {
			t.Fatalf("wanted macos overrides: %+v\ngot: %+v", []KeybindingOverride{alpha}, got)
		}
	})

	t.Run("should still reject a customization that duplicates a stable default", func(t *testing.T) {
		app := loadConfigApp(t, t.TempDir())
		catalog := positionalExtensionCatalog("alpha")
		config := knownKeybindings()
		config.Profiles[0].KnownActions = append(config.Profiles[0].KnownActions, "global.open-extension.alpha")
		config.Profiles[0].Overrides["macos"] = []KeybindingOverride{
			{Action: "global.open-extension.alpha", Keys: []string{"meta+1"}},
		}
		if _, err := app.SaveKeybindings(config, catalog); err == nil {
			t.Fatalf("wanted: duplicate with global.go-home rejected\ngot: nil")
		}
	})

	t.Run("should report a catalog error from settling instead of returning the profiles unsettled", func(t *testing.T) {
		catalog := testKeybindingCatalog()
		catalog.Actions = append(catalog.Actions, catalog.Actions[0])
		if _, err := settleKeybindings(knownKeybindings(), catalog); err == nil {
			t.Fatalf("wanted: duplicate catalog action error\ngot: nil")
		}
	})

	t.Run("should report an invalid or unsupported section, keep it on disk and use factory shortcuts", func(t *testing.T) {
		sections := map[string]struct{ yaml, problem string }{
			"future version": {"keybindings:\n  version: 2\n  active_profile: default\n  profiles:\n    - id: default\n      name: Default\n      modes: {normal: {}}\n", "version 2 is not supported"},
			"wrong shape":    {"keybindings:\n  version: 1\n  activeProfile: Mine\n  profiles: nope\n", "invalid keybindings section"},
			"bad binding":    {"keybindings:\n  version: 1\n  active_profile: mine\n  profiles:\n    - id: mine\n      name: Mine\n      overrides:\n        macos:\n          - action: global.go-home\n            keys: [\"meta+\"]\n", `"meta+" is not a binding`},
		}
		for name, section := range sections {
			t.Run(name, func(t *testing.T) {
				dir := t.TempDir()
				original := "default_address: 127.0.0.1\ndefault_port: \"8080\"\nfirst_run: false\nledger_content_type_exclusion: [image/png]\nprettify: true\nsyntax_mode: auto\ntext_size: default\nvim_enabled: true\nwhen_quitting: ask\nwindow_tabs: system\nwrap_mode: auto\n" + completeHighlightsYAML + section.yaml
				writeAppConfig(t, dir, original)

				app := loadConfigApp(t, dir)
				state := app.GetKeybindings()
				if !strings.Contains(state.Problem, section.problem) {
					t.Fatalf("wanted problem containing: %q\ngot: %q", section.problem, state.Problem)
				}
				if !reflect.DeepEqual(state.Config, factoryKeybindings()) {
					t.Fatalf("wanted factory profile in memory: %+v\ngot: %+v", factoryKeybindings(), state.Config)
				}
				if got := readAppConfig(t, dir); got != original {
					t.Fatalf("wanted file untouched by startup:\n%s\ngot:\n%s", original, got)
				}

				if _, err := app.ToggleFlag("vim_enabled"); err != nil {
					t.Fatalf("toggling vim: %v", err)
				}
				restarted := loadConfigApp(t, dir)
				if restarted.GetKeybindings().Problem == "" {
					t.Fatalf("wanted: problem still reported after a flag write\ngot: none")
				}
				if restarted.GetMarasiConfig().VimEnabled {
					t.Fatalf("wanted: the flag write applied\ngot: vim still enabled")
				}
				want, got := keybindingsSection(t, original), keybindingsSection(t, readAppConfig(t, dir))
				if !reflect.DeepEqual(got, want) {
					t.Fatalf("wanted section kept after a flag write: %v\ngot: %v", want, got)
				}
			})
		}
	})

	t.Run("should leave disk and live config unchanged when the write fails", func(t *testing.T) {
		dir := t.TempDir()
		app := loadConfigApp(t, dir)
		before := readAppConfig(t, dir)
		live := app.GetKeybindings()
		if err := os.Chmod(dir, 0500); err != nil {
			t.Fatalf("making config dir read-only: %v", err)
		}
		t.Cleanup(func() { os.Chmod(dir, 0700) })

		config := factoryKeybindings()
		config.Profiles[0].Overrides["macos"] = []KeybindingOverride{{Action: "global.go-home", Keys: []string{"meta+h"}}}
		if _, err := app.SaveKeybindings(config, testKeybindingCatalog()); err == nil {
			t.Fatalf("wanted: a write error\ngot: nil")
		}
		if after := readAppConfig(t, dir); after != before {
			t.Fatalf("wanted disk unchanged:\n%s\ngot:\n%s", before, after)
		}
		if got := app.GetKeybindings(); !reflect.DeepEqual(got, live) {
			t.Fatalf("wanted live config unchanged: %+v\ngot: %+v", live, got)
		}
		if _, err := app.ToggleFlag("vim_enabled"); err == nil {
			t.Fatalf("wanted: flag write error\ngot: nil")
		}
		if app.GetMarasiConfig().VimEnabled {
			t.Fatalf("wanted: vim flag unchanged after failed write\ngot: toggled")
		}
	})
}

// testKeybindingCatalog describes a small catalog the way the frontend sends
// it: Ledger's drawer-open and drawer-closed contexts are mutually exclusive,
// while the WebSocket drawer context overlaps drawer-open (both eligible at
// once in the same tier).
func testKeybindingCatalog() KeybindingCatalog {
	both := func(mac, other string) map[string][]string {
		return map[string][]string{"macos": {mac}, "windows-linux": {other}}
	}
	return KeybindingCatalog{
		Contexts: []KeybindingContext{
			{ID: "global"},
			{ID: "ledger.drawer-closed"},
			{ID: "ledger.drawer-open.websocket", Overlaps: []string{"ledger.drawer-open"}},
			{ID: "ledger.drawer-open"},
		},
		Actions: []KeybindingAction{
			{ID: "global.open-menu", Context: "global", Defaults: both("meta+k", "ctrl+k")},
			{ID: "global.go-home", Context: "global", Defaults: both("meta+1", "ctrl+1")},
			{ID: "global.go-ledger", Context: "global", Defaults: both("meta+2", "ctrl+2")},
			{ID: "ledger.drawer-closed.open-item", Context: "ledger.drawer-closed", Defaults: both("meta+e", "ctrl+e")},
			{ID: "ledger.drawer-open.websocket.stream", Context: "ledger.drawer-open.websocket", Defaults: both("meta+shift+o", "ctrl+shift+o")},
			{ID: "ledger.drawer-open.close", Context: "ledger.drawer-open", Defaults: both("meta+e", "ctrl+e")},
		},
	}
}

// positionalExtensionCatalog adds extension navigation actions with the
// positional ⌘⌥1–9 defaults the frontend assigns in load order.
func positionalExtensionCatalog(names ...string) KeybindingCatalog {
	catalog := testKeybindingCatalog()
	for i, name := range names {
		catalog.Actions = append(catalog.Actions, KeybindingAction{
			ID:      "global.open-extension." + name,
			Context: "global",
			Defaults: map[string][]string{
				"macos": {fmt.Sprintf("meta+alt+%d", i+1)}, "windows-linux": {fmt.Sprintf("ctrl+alt+%d", i+1)},
			},
			PositionalDefault: true,
		})
	}
	return catalog
}

func testKnownActions() []string {
	var ids []string
	for _, action := range testKeybindingCatalog().Actions {
		ids = append(ids, action.ID)
	}
	slices.Sort(ids)
	return ids
}

// knownKeybindings is the factory section after the Settings modal settled it
// against testKeybindingCatalog: every catalog action is known.
func knownKeybindings() KeybindingConfig {
	config := factoryKeybindings()
	config.Profiles[0].KnownActions = testKnownActions()
	return config
}

// loadConfigApp loads the app config in dir as a fresh app start would.
func loadConfigApp(t *testing.T, dir string) *App {
	t.Helper()
	cfg, err := LoadConfig(dir)
	if err != nil {
		t.Fatalf("loading config: %v", err)
	}
	return &App{Config: cfg}
}

func appConfigPath(dir string) string {
	return filepath.Join(dir, "marasi_appconfig.yaml")
}

func writeAppConfig(t *testing.T, dir, content string) {
	t.Helper()
	if err := os.WriteFile(appConfigPath(dir), []byte(content), 0600); err != nil {
		t.Fatalf("writing app config: %v", err)
	}
}

// keybindingsSection is the parsed keybindings value of an app config file,
// compared as data so the test does not depend on YAML whitespace.
func keybindingsSection(t *testing.T, content string) any {
	t.Helper()
	var parsed map[string]any
	if err := yaml.Unmarshal([]byte(content), &parsed); err != nil {
		t.Fatalf("parsing app config: %v", err)
	}
	return parsed["keybindings"]
}

func readAppConfig(t *testing.T, dir string) string {
	t.Helper()
	data, err := os.ReadFile(appConfigPath(dir))
	if err != nil {
		t.Fatalf("reading app config: %v", err)
	}
	return string(data)
}

// resolveActiveKeybindings is a test helper: it resolves the active profile for both platform
// variants: platform -> action id -> bindings.
func resolveActiveKeybindings(config KeybindingConfig, actions KeybindingCatalog) (map[string]map[string][]string, error) {
	catalog, err := newKeybindingCatalog(actions)
	if err != nil {
		return nil, err
	}
	for _, profile := range config.Profiles {
		if profile.ID == config.ActiveProfile {
			resolved := map[string]map[string][]string{}
			for _, platform := range keybindingPlatforms {
				resolved[platform] = resolveVariant(catalog, profile, platform)
			}
			return resolved, nil
		}
	}
	return nil, fmt.Errorf("active profile %q does not exist", config.ActiveProfile)
}

// letterKeybindingCatalog is testKeybindingCatalog with menu groups, the way
// the frontend describes them: two global groups, two in the Ledger drawer,
// one in the WebSocket drawer and one with the drawer closed. Mirrors the
// menu letter fixtures in profiles.test.js.
func letterKeybindingCatalog() KeybindingCatalog {
	catalog := testKeybindingCatalog()
	catalog.Groups = []KeybindingGroup{
		{ID: "global.go", Context: "global", Label: "Go to", Letter: "G"},
		{ID: "global.project", Context: "global", Label: "Project", Letter: "P"},
		{ID: "ledger.drawer-open.copy", Context: "ledger.drawer-open", Label: "Copy", Letter: "C"},
		{ID: "ledger.drawer-open.send", Context: "ledger.drawer-open", Label: "Send", Letter: "S"},
		{ID: "ledger.drawer-open.websocket.frames", Context: "ledger.drawer-open.websocket", Label: "Frames", Letter: "F"},
		{ID: "ledger.drawer-closed.view", Context: "ledger.drawer-closed", Label: "View", Letter: "V"},
	}
	return catalog
}

// withLetters is the known factory section with the default profile renamed
// Work and holding letter overrides, given as group, letter pairs.
func withLetters(pairs ...string) KeybindingConfig {
	config := knownKeybindings()
	config.Profiles[0].Name = "Work"
	for i := 0; i < len(pairs); i += 2 {
		config.Profiles[0].Letters = append(config.Profiles[0].Letters, KeybindingLetter{Group: pairs[i], Letter: pairs[i+1]})
	}
	return config
}

func TestAppKeybindingMenuLetters(t *testing.T) {
	t.Run("should keep a profile's menu letters across saves and restarts, and write none for factory letters", func(t *testing.T) {
		dir := t.TempDir()
		app := loadConfigApp(t, dir)
		config := withLetters("global.go", "X", "compass.filters", "F")

		saved, err := app.SaveKeybindings(config, letterKeybindingCatalog())
		if err != nil {
			t.Fatalf("saving keybindings: %v", err)
		}
		want := []KeybindingLetter{{Group: "global.go", Letter: "X"}, {Group: "compass.filters", Letter: "F"}}
		if !reflect.DeepEqual(saved.Config.Profiles[0].Letters, want) {
			t.Fatalf("wanted: %+v\ngot: %+v", want, saved.Config.Profiles[0].Letters)
		}
		restarted := loadConfigApp(t, dir).GetKeybindings()
		if restarted.Problem != "" || !reflect.DeepEqual(restarted.Config.Profiles[0].Letters, want) {
			t.Fatalf("wanted after restart: %+v\ngot: %+v (problem %q)", want, restarted.Config.Profiles[0].Letters, restarted.Problem)
		}
		if section := readAppConfig(t, dir); !strings.Contains(section, "letters:") || !strings.Contains(section, "group: global.go") {
			t.Fatalf("wanted the letters in the app config\ngot:\n%s", section)
		}

		// Reset: the profile back on the factory letters stores none.
		if _, err := app.SaveKeybindings(withLetters(), letterKeybindingCatalog()); err != nil {
			t.Fatalf("saving the reset profile: %v", err)
		}
		if section := readAppConfig(t, dir); strings.Contains(section, "letters") {
			t.Fatalf("wanted no letters after a reset\ngot:\n%s", section)
		}
		if got := loadConfigApp(t, dir).GetKeybindings().Config.Profiles[0].Letters; len(got) != 0 {
			t.Fatalf("wanted the factory letters after a reset\ngot: %+v", got)
		}
	})

	t.Run("should refuse a letter clash or an unusable letter, naming the groups, and leave disk unchanged", func(t *testing.T) {
		cases := map[string]struct {
			config KeybindingConfig
			want   string
		}{
			"page group on a global letter":    {withLetters("ledger.drawer-open.copy", "G"), `profile "Work": Go to (global) and Copy (ledger.drawer-open) both use menu letter G`},
			"two groups of one page context":   {withLetters("ledger.drawer-open.send", "C"), `profile "Work": Copy (ledger.drawer-open) and Send (ledger.drawer-open) both use menu letter C`},
			"two global groups":                {withLetters("global.project", "G"), `profile "Work": Go to (global) and Project (global) both use menu letter G`},
			"groups in overlapping contexts":   {withLetters("ledger.drawer-open.websocket.frames", "S"), `profile "Work": Send (ledger.drawer-open) and Frames (ledger.drawer-open.websocket) both use menu letter S`},
			"K":                                {withLetters("global.go", "K"), `profile "Work": Go to (global): menu letter K is reserved; K, Q and H are never menu letters`},
			"Q":                                {withLetters("ledger.drawer-open.copy", "Q"), `profile "Work": Copy (ledger.drawer-open): menu letter Q is reserved; K, Q and H are never menu letters`},
			"H":                                {withLetters("global.go", "H"), `profile "Work": Go to (global): menu letter H is reserved; K, Q and H are never menu letters`},
			"a digit":                          {withLetters("global.go", "1"), `profile "Work": Go to (global): menu letter "1" is not a single letter A–Z`},
			"a lowercase letter":               {withLetters("global.go", "x"), `profile "Work": Go to (global): menu letter "x" is not a single letter A–Z`},
			"two letters":                      {withLetters("global.go", "XY"), `profile "Work": Go to (global): menu letter "XY" is not a single letter A–Z`},
			"no letter":                        {withLetters("global.go", ""), `profile "Work": Go to (global): menu letter "" is not a single letter A–Z`},
			"a reserved letter, dormant group": {withLetters("compass.filters", "Q"), `profile "Work": compass.filters: menu letter Q is reserved; K, Q and H are never menu letters`},
			"an invalid group id":              {withLetters("Go to", "X"), `profile "Work" menu group "Go to": invalid group id`},
			"a group given twice":              {withLetters("global.go", "X", "global.go", "Y"), `profile "Work": Go to (global): menu letter given twice`},
		}
		for name, c := range cases {
			t.Run(name, func(t *testing.T) {
				dir := t.TempDir()
				app := loadConfigApp(t, dir)
				before := readAppConfig(t, dir)
				live := app.GetKeybindings()

				_, err := app.SaveKeybindings(c.config, letterKeybindingCatalog())
				if err == nil || !strings.Contains(err.Error(), c.want) {
					t.Fatalf("wanted an error containing: %q\ngot: %v", c.want, err)
				}
				if after := readAppConfig(t, dir); after != before {
					t.Fatalf("wanted disk unchanged:\n%s\ngot:\n%s", before, after)
				}
				if got := app.GetKeybindings(); !reflect.DeepEqual(got, live) {
					t.Fatalf("wanted live config unchanged: %+v\ngot: %+v", live, got)
				}
			})
		}
	})

	// ⌥ (Alt) + a group's letter opens it in the menu, so no action a key
	// reaches in that menu may be bound to it.
	t.Run("should refuse an action bound to ⌥ + the letter of a group in its menu, per platform", func(t *testing.T) {
		bound := func(platform, action, key string, letters ...string) KeybindingConfig {
			config := withLetters(letters...)
			config.Profiles[0].Overrides[platform] = []KeybindingOverride{{Action: action, Keys: []string{key}}}
			return config
		}
		refused := map[string]struct {
			config KeybindingConfig
			want   string
		}{
			"a page action on a global letter": {bound("macos", "ledger.drawer-closed.open-item", "alt+p"),
				`profile "Work" (macos): alt+p opens Project (global) in the menu but is bound to ledger.drawer-closed.open-item (ledger.drawer-closed)`},
			"a global action on a page letter": {bound("windows-linux", "global.go-home", "alt+c"),
				`profile "Work" (windows-linux): alt+c opens Copy (ledger.drawer-open) in the menu but is bound to global.go-home (global)`},
			"a moved letter": {bound("macos", "ledger.drawer-open.close", "alt+e", "global.go", "E"),
				`profile "Work" (macos): alt+e opens Go to (global) in the menu but is bound to ledger.drawer-open.close (ledger.drawer-open)`},
		}
		for name, c := range refused {
			t.Run(name, func(t *testing.T) {
				_, err := loadConfigApp(t, t.TempDir()).SaveKeybindings(c.config, letterKeybindingCatalog())
				if err == nil || !strings.Contains(err.Error(), c.want) {
					t.Fatalf("wanted an error containing: %q\ngot: %v", c.want, err)
				}
			})
		}
		// ⌘ + the letter is another key, and a page group's letter is free
		// in another page's menu.
		for _, config := range []KeybindingConfig{
			bound("macos", "ledger.drawer-closed.open-item", "meta+p"),
			bound("macos", "ledger.drawer-closed.open-item", "alt+c"),
		} {
			if _, err := loadConfigApp(t, t.TempDir()).SaveKeybindings(config, letterKeybindingCatalog()); err != nil {
				t.Fatalf("wanted the save to succeed: %v", err)
			}
		}
	})

	t.Run("should allow groups in different page contexts to share a letter, and a moved letter to free the factory one", func(t *testing.T) {
		for _, config := range []KeybindingConfig{
			withLetters("ledger.drawer-closed.view", "C", "ledger.drawer-open.websocket.frames", "V"),
			withLetters("global.go", "X", "ledger.drawer-open.copy", "G"),
			withLetters("compass.filters", "G"),
		} {
			if _, err := loadConfigApp(t, t.TempDir()).SaveKeybindings(config, letterKeybindingCatalog()); err != nil {
				t.Fatalf("wanted %+v saved\ngot: %v", config.Profiles[0].Letters, err)
			}
		}
	})

	// A letter problem never drops the profile on load (the "keybinding
	// profiles override factory defaults" ADR): the frontend ignores a letter
	// it can't use, and only a save is refused.
	t.Run("should keep a saved profile whose menu letters can't be used, and refuse to save it", func(t *testing.T) {
		dir := t.TempDir()
		writeAppConfig(t, dir, "keybindings:\n  version: 1\n  active_profile: mine\n  profiles:\n    - id: mine\n      name: Mine\n"+
			"      overrides:\n        macos:\n          - action: global.go-home\n            keys: [meta+j]\n"+
			"      letters:\n        - group: global.go\n          letter: K\n        - group: global.project\n          letter: X\n        - group: global.project\n          letter: \"Y\"\n")

		app := loadConfigApp(t, dir)
		state := app.GetKeybindings()
		if state.Problem != "" {
			t.Fatalf("wanted no problem\ngot: %q", state.Problem)
		}
		profile := state.Config.Profiles[0]
		wantLetters := []KeybindingLetter{{Group: "global.go", Letter: "K"}, {Group: "global.project", Letter: "X"}, {Group: "global.project", Letter: "Y"}}
		if profile.ID != "mine" || !reflect.DeepEqual(profile.Letters, wantLetters) || !reflect.DeepEqual(profile.Overrides[platformMacOS][0].Keys, []string{"meta+j"}) {
			t.Fatalf("wanted the saved profile kept\ngot: %+v", profile)
		}
		_, err := app.SaveKeybindings(state.Config, letterKeybindingCatalog())
		for _, want := range []string{
			`profile "Mine": Go to (global): menu letter K is reserved; K, Q and H are never menu letters`,
			`profile "Mine": Project (global): menu letter given twice`,
		} {
			if err == nil || !strings.Contains(err.Error(), want) {
				t.Fatalf("wanted the save refused with %q\ngot: %v", want, err)
			}
		}
	})
}
