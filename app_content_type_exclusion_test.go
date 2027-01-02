package main

import (
	"slices"
	"strings"
	"testing"
)

func assertStrings(t *testing.T, want, got []string) {
	t.Helper()
	if !slices.Equal(want, got) {
		t.Fatalf("\nwanted:\n%q\ngot:\n%q", want, got)
	}
}

func TestAppDefaultExclusionPersistsInTheAppConfig(t *testing.T) {
	dir := t.TempDir()
	app := loadConfigApp(t, dir)

	if err := app.SetDefaultContentTypeExclusion([]string{"Image/PNG", "font/*"}); err != nil {
		t.Fatalf("setting app default: %v", err)
	}

	assertStrings(t, []string{"image/png", "font/*"}, app.GetDefaultContentTypeExclusion())
	assertStrings(t, []string{"image/png", "font/*"}, loadConfigApp(t, dir).GetDefaultContentTypeExclusion())
}

func TestAnUnreadableAppDefaultExclusionFallsBackToTheSeededList(t *testing.T) {
	dir := t.TempDir()
	writeAppConfig(t, dir, "ledger_content_type_exclusion: not-a-list\n")

	got := loadConfigApp(t, dir).GetDefaultContentTypeExclusion()

	assertStrings(t, seededContentTypeExclusion, got)
}

func TestAppDefaultSourcesPersistInTheAppConfig(t *testing.T) {
	dir := t.TempDir()
	// A config file from before the setting existed.
	writeAppConfig(t, dir, "ledger_content_type_exclusion:\n  - image/png\n")
	app := loadConfigApp(t, dir)
	assertStrings(t, []string{"armory"}, app.GetDefaultSourceExclusion())

	for _, want := range [][]string{{"armory", "launchpad", "rig"}, {"rig"}, {}} {
		if err := app.SetDefaultSourceExclusion(want); err != nil {
			t.Fatalf("setting the default sources to %q: %v", want, err)
		}
		assertStrings(t, want, app.GetDefaultSourceExclusion())
		reloaded := loadConfigApp(t, dir)
		assertStrings(t, want, reloaded.GetDefaultSourceExclusion())
		assertStrings(t, []string{"image/png"}, reloaded.GetDefaultContentTypeExclusion())
	}

	if err := app.SetDefaultSourceExclusion([]string{"extension"}); err == nil {
		t.Fatal("expected an unknown source to be refused")
	}
	assertStrings(t, []string{}, loadConfigApp(t, dir).GetDefaultSourceExclusion())
}

func TestUnreadableDefaultSourcesFallBackToArmory(t *testing.T) {
	for _, value := range []string{"not-a-list", "[extension]"} {
		dir := t.TempDir()
		writeAppConfig(t, dir, "ledger_source_exclusion: "+value+"\n")

		assertStrings(t, []string{"armory"}, loadConfigApp(t, dir).GetDefaultSourceExclusion())
	}
}

func TestDefaultExclusionShowsOctetStreamsSVGAndXML(t *testing.T) {
	got := loadConfigApp(t, t.TempDir()).GetDefaultContentTypeExclusion()

	for _, shown := range []string{
		"application/octet-stream", "binary/octet-stream", "image/svg+xml",
		"application/vnd.apple.installer+xml", "application/vnd.mozilla.xul+xml",
	} {
		if slices.Contains(got, shown) {
			t.Fatalf("expected %s to be shown by default, but it was in the default exclusion", shown)
		}
	}
}

func TestDefaultExclusionHidesEveryScriptType(t *testing.T) {
	got := loadConfigApp(t, t.TempDir()).GetDefaultContentTypeExclusion()

	for _, hidden := range []string{
		"application/javascript", "text/javascript", "application/x-javascript",
		"application/ecmascript", "text/ecmascript",
	} {
		if !slices.Contains(got, hidden) {
			t.Fatalf("expected %s in the default exclusion, got %q", hidden, got)
		}
	}
}

func writeExclusion(t *testing.T, dir string, values []string) {
	t.Helper()
	content := "ledger_content_type_exclusion:\n"
	for _, v := range values {
		content += "  - " + v + "\n"
	}
	writeAppConfig(t, dir, content)
}

func TestAnUneditedEarlierSeedMovesToTheCurrentSeed(t *testing.T) {
	for i, seed := range earlierSeededExclusions() {
		dir := t.TempDir()
		reversed := slices.Clone(seed)
		slices.Reverse(reversed)
		writeExclusion(t, dir, reversed)

		got := loadConfigApp(t, dir).GetDefaultContentTypeExclusion()

		assertStrings(t, seededContentTypeExclusion, got)
		assertStrings(t, seededContentTypeExclusion, loadConfigApp(t, dir).GetDefaultContentTypeExclusion())
		if !strings.Contains(readAppConfig(t, dir), "text/javascript") {
			t.Fatalf("seed %d: expected the migrated list written to the app config", i)
		}
	}
}

func TestAnEditedExclusionIsKept(t *testing.T) {
	dir := t.TempDir()
	edited := append(slices.Clone(earlierSeededExclusions()[0]), "application/x-protobuf")
	writeExclusion(t, dir, edited)

	assertStrings(t, edited, loadConfigApp(t, dir).GetDefaultContentTypeExclusion())
}
