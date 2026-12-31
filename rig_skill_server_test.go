//go:build server

package main

import (
	"strings"
	"testing"
)

func TestRigSkillServerBuildModeAndRefusals(t *testing.T) {
	app := newTestApp(t)

	st, err := app.GetRigSkillStatus("")
	if err != nil {
		t.Fatalf("GetRigSkillStatus in server build: %v", err)
	}
	if st.Mode != "server" {
		t.Fatalf("mode = %q, want server", st.Mode)
	}
	if st.DownloadURL != rigSkillDownloadURL {
		t.Fatalf("download_url = %q, want %q", st.DownloadURL, rigSkillDownloadURL)
	}
	if st.FileCount == 0 || len(st.BundledHash) != 64 {
		t.Fatalf("unexpected bundled metadata: count=%d hash=%q", st.FileCount, st.BundledHash)
	}

	if _, err := app.InstallRigSkill("", true); err == nil || !strings.Contains(err.Error(), codeSkillInstallUnsupported) {
		t.Fatalf("InstallRigSkill in server build err = %v, want %s", err, codeSkillInstallUnsupported)
	}
	if _, err := app.BrowseRigSkillDirectory(); err == nil || !strings.Contains(err.Error(), codeSkillInstallUnsupported) {
		t.Fatalf("BrowseRigSkillDirectory in server build err = %v, want %s", err, codeSkillInstallUnsupported)
	}
}
