package main

import (
	"archive/zip"
	"bytes"
	"errors"
	"io"
	"io/fs"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"testing"
)

func newTestSkillApp(t *testing.T) (*App, string) {
	t.Helper()
	app := newTestApp(t)
	home := t.TempDir()
	app.userHomeDir = func() (string, error) { return home, nil }
	return app, home
}

func listSkillFiles(t *testing.T, fsys fs.FS) map[string][]byte {
	t.Helper()
	out := make(map[string][]byte)
	err := fs.WalkDir(fsys, ".", func(p string, d fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		if p == "." || d.IsDir() {
			return nil
		}
		data, err := fs.ReadFile(fsys, p)
		if err != nil {
			return err
		}
		out[p] = data
		return nil
	})
	if err != nil {
		t.Fatalf("walking skill fs: %v", err)
	}
	return out
}

func assertNoSkillTempDirs(t *testing.T, parentDir string) {
	t.Helper()
	entries, err := os.ReadDir(parentDir)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return
		}
		t.Fatalf("reading %s: %v", parentDir, err)
	}
	for _, entry := range entries {
		if strings.HasPrefix(entry.Name(), ".marasi-rig-ui-") {
			t.Fatalf("leftover temp entry in %s: %s", parentDir, entry.Name())
		}
	}
}

func TestEmbeddedRigSkillMatchesDiskTree(t *testing.T) {
	embeddedTree, bundledHash, count, err := getBundledRigSkill()
	if err != nil {
		t.Fatalf("getBundledRigSkill: %v", err)
	}
	embeddedFiles := listSkillFiles(t, embeddedTree)
	diskFiles := listSkillFiles(t, os.DirFS(rigSkillEmbedRoot))

	if count != len(embeddedFiles) {
		t.Fatalf("fileCount %d != len(embeddedFiles) %d", count, len(embeddedFiles))
	}
	if len(embeddedFiles) != len(diskFiles) {
		t.Fatalf("embedded has %d files, disk has %d files", len(embeddedFiles), len(diskFiles))
	}
	if _, ok := embeddedFiles["references/starter/.gitignore"]; !ok {
		t.Fatal("embedded skill missing dotfile references/starter/.gitignore")
	}
	if _, ok := embeddedFiles["SKILL.md"]; !ok {
		t.Fatal("embedded skill missing SKILL.md")
	}
	if len(bundledHash) != 64 {
		t.Fatalf("bundledHash %q is not a 64-char SHA-256 hex digest", bundledHash)
	}

	for rel, diskData := range diskFiles {
		embData, ok := embeddedFiles[rel]
		if !ok {
			t.Fatalf("embedded skill missing %s", rel)
		}
		if !bytes.Equal(embData, diskData) {
			t.Fatalf("embedded %s differs from disk", rel)
		}
	}
	for rel := range embeddedFiles {
		if _, ok := diskFiles[rel]; !ok {
			t.Fatalf("embedded skill has stray path %s not on disk", rel)
		}
	}
}

func TestRigSkillFreshInstallStatusAndOverwrite(t *testing.T) {
	if serverBuild {
		t.Skip("desktop filesystem install test")
	}
	app, home := newTestSkillApp(t)
	defaultParent := filepath.Join(home, ".agents", "skills")
	defaultTarget := filepath.Join(defaultParent, rigSkillName)

	// 1. Fresh state -> not_installed
	st, err := app.GetRigSkillStatus("")
	if err != nil {
		t.Fatalf("GetRigSkillStatus: %v", err)
	}
	if st.Mode != "desktop" || st.Status != "not_installed" {
		t.Fatalf("status = (%q, %q), want (desktop, not_installed)", st.Mode, st.Status)
	}
	if st.ParentDir != defaultParent || st.InstallPath != defaultTarget {
		t.Fatalf("paths = (%q, %q), want (%q, %q)", st.ParentDir, st.InstallPath, defaultParent, defaultTarget)
	}
	if len(st.Presets) != 3 || st.Presets[0].Path != defaultParent {
		t.Fatalf("unexpected presets: %+v", st.Presets)
	}

	// 2. Fresh install -> creates all 18 files including .gitignore
	res, err := app.InstallRigSkill("", false)
	if err != nil {
		t.Fatalf("InstallRigSkill fresh: %v", err)
	}
	if res.Replaced || res.InstallPath != defaultTarget || res.FileCount != st.FileCount {
		t.Fatalf("unexpected fresh install result: %+v", res)
	}
	assertNoSkillTempDirs(t, defaultParent)

	installedFiles := listSkillFiles(t, os.DirFS(defaultTarget))
	embeddedTree, _, _, _ := getBundledRigSkill()
	embeddedFiles := listSkillFiles(t, embeddedTree)
	if len(installedFiles) != len(embeddedFiles) {
		t.Fatalf("installed %d files, want %d", len(installedFiles), len(embeddedFiles))
	}
	if _, ok := installedFiles["references/starter/.gitignore"]; !ok {
		t.Fatal("installed skill missing dotfile references/starter/.gitignore")
	}

	// 3. Re-checking status -> up_to_date with matching hash
	st, err = app.GetRigSkillStatus("")
	if err != nil {
		t.Fatalf("GetRigSkillStatus after install: %v", err)
	}
	if st.Status != "up_to_date" || st.InstalledHash != st.BundledHash {
		t.Fatalf("status = %q hash = %q, want up_to_date matching %q", st.Status, st.InstalledHash, st.BundledHash)
	}

	// 4. Overwrite without confirm -> refused with skill_already_exists
	if _, err := app.InstallRigSkill("", false); err == nil || !strings.Contains(err.Error(), codeSkillAlreadyExists) {
		t.Fatalf("overwrite=false error = %v, want %s", err, codeSkillAlreadyExists)
	}

	// 5. Modify an installed file and add a stray file -> update_available
	if err := os.WriteFile(filepath.Join(defaultTarget, "SKILL.md"), []byte("local edit"), 0o644); err != nil {
		t.Fatal(err)
	}
	strayFile := filepath.Join(defaultTarget, "stray.txt")
	if err := os.WriteFile(strayFile, []byte("extra"), 0o644); err != nil {
		t.Fatal(err)
	}

	st, err = app.GetRigSkillStatus("")
	if err != nil {
		t.Fatalf("GetRigSkillStatus after edit: %v", err)
	}
	if st.Status != "update_available" || st.InstalledHash == st.BundledHash {
		t.Fatalf("status = %q hash = %q, want update_available differing from %q", st.Status, st.InstalledHash, st.BundledHash)
	}

	// 6. Still refuses overwrite without confirm flag
	if _, err := app.InstallRigSkill("", false); err == nil || !strings.Contains(err.Error(), codeSkillAlreadyExists) {
		t.Fatalf("overwrite=false on modified dir error = %v, want %s", err, codeSkillAlreadyExists)
	}

	// 7. Confirmed overwrite replaces atomically and drops stray files
	res, err = app.InstallRigSkill("", true)
	if err != nil {
		t.Fatalf("InstallRigSkill overwrite=true: %v", err)
	}
	if !res.Replaced {
		t.Fatal("expected Replaced=true on overwrite")
	}
	assertNoSkillTempDirs(t, defaultParent)
	if _, err := os.Stat(strayFile); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("stray file still exists after atomic replacement: err=%v", err)
	}
	st, err = app.GetRigSkillStatus("")
	if err != nil {
		t.Fatalf("GetRigSkillStatus after overwrite: %v", err)
	}
	if st.Status != "up_to_date" || st.InstalledHash != st.BundledHash {
		t.Fatalf("status = %q after overwrite, want up_to_date", st.Status)
	}
}

func TestRigSkillCustomParentDirectoryAndTildeExpansion(t *testing.T) {
	if serverBuild {
		t.Skip("desktop filesystem install test")
	}
	app, home := newTestSkillApp(t)

	// Install via tilde preset (~/.claude/skills)
	res, err := app.InstallRigSkill("~/.claude/skills", false)
	if err != nil {
		t.Fatalf("InstallRigSkill tilde: %v", err)
	}
	wantClaude := filepath.Join(home, ".claude", "skills", rigSkillName)
	if res.InstallPath != wantClaude {
		t.Fatalf("install path = %q, want %q", res.InstallPath, wantClaude)
	}
	if _, err := os.Stat(filepath.Join(wantClaude, "SKILL.md")); err != nil {
		t.Fatalf("missing SKILL.md in %s: %v", wantClaude, err)
	}

	// Default ~/.agents/skills must still be untouched / not_installed
	defaultStatus, err := app.GetRigSkillStatus("")
	if err != nil {
		t.Fatal(err)
	}
	if defaultStatus.Status != "not_installed" {
		t.Fatalf("default dir status = %q, want not_installed", defaultStatus.Status)
	}
	claudeStatus, err := app.GetRigSkillStatus("~/.claude/skills")
	if err != nil {
		t.Fatal(err)
	}
	if claudeStatus.Status != "up_to_date" {
		t.Fatalf("claude dir status = %q, want up_to_date", claudeStatus.Status)
	}

	// Install into arbitrary custom absolute directory
	customParent := filepath.Join(t.TempDir(), "custom-skills")
	customRes, err := app.InstallRigSkill(customParent, false)
	if err != nil {
		t.Fatalf("InstallRigSkill custom: %v", err)
	}
	wantCustom := filepath.Join(customParent, rigSkillName)
	if customRes.InstallPath != wantCustom {
		t.Fatalf("custom install path = %q, want %q", customRes.InstallPath, wantCustom)
	}
	if _, err := os.Stat(filepath.Join(wantCustom, "references", "starter", ".gitignore")); err != nil {
		t.Fatalf("custom install missing .gitignore: %v", err)
	}
}

func TestRigSkillRejectsInvalidPathsAndSymlinks(t *testing.T) {
	if serverBuild {
		t.Skip("desktop filesystem install test")
	}
	app, home := newTestSkillApp(t)

	for _, bad := range []string{"relative/path", "../escape", "~other/skills", "/\x00bad", string(filepath.Separator)} {
		if _, err := app.GetRigSkillStatus(bad); err == nil || !strings.Contains(err.Error(), codeSkillPathInvalid) {
			t.Errorf("GetRigSkillStatus(%q) error = %v, want %s", bad, err, codeSkillPathInvalid)
		}
		if _, err := app.InstallRigSkill(bad, true); err == nil || !strings.Contains(err.Error(), codeSkillPathInvalid) {
			t.Errorf("InstallRigSkill(%q) error = %v, want %s", bad, err, codeSkillPathInvalid)
		}
	}

	// Symlink parentDir is refused and its real target stays untouched
	outside := t.TempDir()
	symlinkParent := filepath.Join(home, "linked-skills")
	if err := os.Symlink(outside, symlinkParent); err != nil {
		t.Skipf("symlinks unavailable: %v", err)
	}
	if _, err := app.InstallRigSkill(symlinkParent, true); err == nil || !strings.Contains(err.Error(), codeSkillPathInvalid) {
		t.Fatalf("symlink parent error = %v, want %s", err, codeSkillPathInvalid)
	}
	if _, err := os.Stat(filepath.Join(outside, rigSkillName)); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("install wrote through symlink parent into %s", outside)
	}

	// Symlink targetDir (parent/marasi-rig-ui -> outside) is refused
	realParent := filepath.Join(home, "real-skills")
	if err := os.MkdirAll(realParent, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(outside, filepath.Join(realParent, rigSkillName)); err != nil {
		t.Fatal(err)
	}
	if _, err := app.InstallRigSkill(realParent, true); err == nil || !strings.Contains(err.Error(), codeSkillPathInvalid) {
		t.Fatalf("symlink target error = %v, want %s", err, codeSkillPathInvalid)
	}

	// Symlink placed inside an existing skill directory is never followed during hashing
	inspectParent := filepath.Join(home, "inspect-skills")
	if _, err := app.InstallRigSkill(inspectParent, false); err != nil {
		t.Fatal(err)
	}
	secretFile := filepath.Join(outside, "secret.txt")
	if err := os.WriteFile(secretFile, []byte("top-secret"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(secretFile, filepath.Join(inspectParent, rigSkillName, "leak.txt")); err != nil {
		t.Fatal(err)
	}
	st, err := app.GetRigSkillStatus(inspectParent)
	if err != nil {
		t.Fatalf("GetRigSkillStatus with inner symlink: %v", err)
	}
	if st.Status != "update_available" || st.InstalledHash != "" {
		t.Fatalf("status=%q hash=%q, want update_available with empty hash for inner symlink", st.Status, st.InstalledHash)
	}
}

func TestRigSkillAtomicSwapRollbackLeavesNoTempDirs(t *testing.T) {
	if serverBuild {
		t.Skip("desktop filesystem install test")
	}
	app, home := newTestSkillApp(t)
	parent := filepath.Join(home, "atomic-skills")
	target := filepath.Join(parent, rigSkillName)

	// Case 1: write failure mid-copy on fresh install -> no target, no temp dirs
	writes := 0
	failWrite := defaultSkillInstallOps()
	failWrite.writeFile = func(name string, data []byte, perm os.FileMode) error {
		writes++
		if writes == 5 {
			return errors.New("simulated disk full")
		}
		return os.WriteFile(name, data, perm)
	}
	if _, err := app.installRigSkillWithOps(parent, false, failWrite); err == nil {
		t.Fatal("expected mid-copy failure")
	}
	if _, err := os.Stat(target); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("partial target left behind after copy error: err=%v", err)
	}
	assertNoSkillTempDirs(t, parent)

	// Seed an existing target directory with sentinel content
	if err := os.MkdirAll(target, 0o755); err != nil {
		t.Fatal(err)
	}
	sentinel := filepath.Join(target, "SKILL.md")
	if err := os.WriteFile(sentinel, []byte("original-user-copy"), 0o644); err != nil {
		t.Fatal(err)
	}

	// Case 2: failure on backup rename -> original intact, no temp dirs
	failFirstRename := defaultSkillInstallOps()
	failFirstRename.rename = func(oldpath, newpath string) error {
		return errors.New("simulated rename busy")
	}
	if _, err := app.installRigSkillWithOps(parent, true, failFirstRename); err == nil {
		t.Fatal("expected first-rename failure")
	}
	got, err := os.ReadFile(sentinel)
	if err != nil || string(got) != "original-user-copy" {
		t.Fatalf("original copy damaged after first-rename failure: got=%q err=%v", got, err)
	}
	assertNoSkillTempDirs(t, parent)

	// Case 3: failure on swap rename -> original rolled back intact, no temp dirs
	renameCalls := 0
	failSwapRename := defaultSkillInstallOps()
	failSwapRename.rename = func(oldpath, newpath string) error {
		renameCalls++
		if renameCalls == 2 {
			return errors.New("simulated swap failure")
		}
		return os.Rename(oldpath, newpath)
	}
	if _, err := app.installRigSkillWithOps(parent, true, failSwapRename); err == nil {
		t.Fatal("expected swap-rename failure")
	}
	got, err = os.ReadFile(sentinel)
	if err != nil || string(got) != "original-user-copy" {
		t.Fatalf("original copy not restored after swap failure: got=%q err=%v", got, err)
	}
	assertNoSkillTempDirs(t, parent)
}

func TestRigSkillBrowseDirectory(t *testing.T) {
	if serverBuild {
		t.Skip("desktop filesystem install test")
	}
	app, _ := newTestSkillApp(t)
	var gotOpts openDialogOptions
	app.openFileDialog = func(opts openDialogOptions) (string, error) {
		gotOpts = opts
		return "/tmp/picked-skills", nil
	}
	dir, err := app.BrowseRigSkillDirectory()
	if err != nil {
		t.Fatalf("BrowseRigSkillDirectory: %v", err)
	}
	if dir != "/tmp/picked-skills" {
		t.Fatalf("dir = %q, want /tmp/picked-skills", dir)
	}
	if !gotOpts.Folder {
		t.Fatal("expected Folder=true on openDialogOptions")
	}
}

func TestRigSkillZipArchiveAndHandler(t *testing.T) {
	fallback := http.HandlerFunc(func(rw http.ResponseWriter, req *http.Request) {
		rw.WriteHeader(http.StatusTeapot)
	})
	h := rigSkillZipHandler(fallback)

	// Unrelated path falls through
	other := httptest.NewRecorder()
	h.ServeHTTP(other, httptest.NewRequest(http.MethodGet, "/index.html", nil))
	if other.Code != http.StatusTeapot {
		t.Fatalf("unrelated path status = %d, want 418", other.Code)
	}

	// Opaque origin from sandboxed iframe is forbidden
	opaqueReq := httptest.NewRequest(http.MethodGet, rigSkillDownloadURL, nil)
	opaqueReq.Header.Set("Origin", "null")
	opaqueRec := httptest.NewRecorder()
	h.ServeHTTP(opaqueRec, opaqueReq)
	if opaqueRec.Code != http.StatusForbidden {
		t.Fatalf("Origin: null status = %d, want 403", opaqueRec.Code)
	}

	// Non-GET/HEAD rejected with 405
	postRec := httptest.NewRecorder()
	h.ServeHTTP(postRec, httptest.NewRequest(http.MethodPost, rigSkillDownloadURL, nil))
	if postRec.Code != http.StatusMethodNotAllowed {
		t.Fatalf("POST status = %d, want 405", postRec.Code)
	}

	// HEAD returns headers and empty body
	headRec := httptest.NewRecorder()
	h.ServeHTTP(headRec, httptest.NewRequest(http.MethodHead, rigSkillDownloadURL, nil))
	if headRec.Code != http.StatusOK || headRec.Body.Len() != 0 {
		t.Fatalf("HEAD status=%d bodyLen=%d", headRec.Code, headRec.Body.Len())
	}

	// GET returns full deterministic zip matching embedded tree byte-for-byte
	getRec := httptest.NewRecorder()
	h.ServeHTTP(getRec, httptest.NewRequest(http.MethodGet, rigSkillDownloadURL, nil))
	if getRec.Code != http.StatusOK {
		t.Fatalf("GET status = %d, want 200", getRec.Code)
	}
	if ct := getRec.Header().Get("Content-Type"); ct != "application/zip" {
		t.Fatalf("Content-Type = %q, want application/zip", ct)
	}
	if cd := getRec.Header().Get("Content-Disposition"); !strings.Contains(cd, "marasi-rig-ui.zip") {
		t.Fatalf("Content-Disposition = %q", cd)
	}
	embeddedTree, bundledHash, _, err := getBundledRigSkill()
	if err != nil {
		t.Fatal(err)
	}
	if gotHash := getRec.Header().Get("X-Marasi-Skill-SHA256"); gotHash != bundledHash {
		t.Fatalf("X-Marasi-Skill-SHA256 = %q, want %q", gotHash, bundledHash)
	}

	zr, err := zip.NewReader(bytes.NewReader(getRec.Body.Bytes()), int64(getRec.Body.Len()))
	if err != nil {
		t.Fatalf("opening zip: %v", err)
	}
	embeddedFiles := listSkillFiles(t, embeddedTree)
	if len(zr.File) != len(embeddedFiles) {
		t.Fatalf("zip has %d entries, want %d", len(zr.File), len(embeddedFiles))
	}
	zipNames := make([]string, 0, len(zr.File))
	for _, f := range zr.File {
		zipNames = append(zipNames, f.Name)
		rel, ok := strings.CutPrefix(f.Name, rigSkillName+"/")
		if !ok {
			t.Fatalf("zip entry %q does not start with %s/", f.Name, rigSkillName)
		}
		wantData, exists := embeddedFiles[rel]
		if !exists {
			t.Fatalf("zip has unexpected entry %q", f.Name)
		}
		rc, err := f.Open()
		if err != nil {
			t.Fatalf("open zip entry %s: %v", f.Name, err)
		}
		gotData, err := io.ReadAll(rc)
		_ = rc.Close()
		if err != nil {
			t.Fatalf("read zip entry %s: %v", f.Name, err)
		}
		if !bytes.Equal(gotData, wantData) {
			t.Fatalf("zip entry %s bytes differ from embedded tree", f.Name)
		}
	}
	if !sort.StringsAreSorted(zipNames) {
		t.Fatalf("zip entries are not sorted deterministically: %v", zipNames)
	}
}
