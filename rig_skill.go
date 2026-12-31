package main

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"embed"
	"encoding/hex"
	"errors"
	"fmt"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

//go:embed all:skills/marasi-rig-ui
var embeddedRigSkillFS embed.FS

const (
	rigSkillName        = "marasi-rig-ui"
	rigSkillEmbedRoot   = "skills/marasi-rig-ui"
	rigSkillDownloadURL = "/skills/marasi-rig-ui.zip"
)

// RigSkillPreset is a quick-pick parent skills directory offered by the UI.
type RigSkillPreset struct {
	ID    string `json:"id"`
	Label string `json:"label"`
	Path  string `json:"path"`
}

// RigSkillStatus describes the bundled marasi-rig-ui skill and, on desktop,
// whether the chosen parent directory already has it installed.
type RigSkillStatus struct {
	Name          string           `json:"name"`
	Mode          string           `json:"mode"`
	ParentDir     string           `json:"parent_dir"`
	InstallPath   string           `json:"install_path"`
	Status        string           `json:"status"`
	BundledHash   string           `json:"bundled_hash"`
	InstalledHash string           `json:"installed_hash"`
	FileCount     int              `json:"file_count"`
	Presets       []RigSkillPreset `json:"presets"`
	DownloadURL   string           `json:"download_url"`
}

// RigSkillInstallResult reports a completed desktop skill installation.
type RigSkillInstallResult struct {
	ParentDir   string `json:"parent_dir"`
	InstallPath string `json:"install_path"`
	BundledHash string `json:"bundled_hash"`
	FileCount   int    `json:"file_count"`
	Replaced    bool   `json:"replaced"`
}

type bundledRigSkillInfo struct {
	tree  fs.FS
	hash  string
	count int
	err   error
}

var (
	bundledSkillOnce sync.Once
	bundledSkill     bundledRigSkillInfo

	rigSkillZipOnce sync.Once
	rigSkillZipData []byte
	rigSkillZipErr  error
)

func getBundledRigSkill() (fs.FS, string, int, error) {
	bundledSkillOnce.Do(func() {
		sub, err := fs.Sub(embeddedRigSkillFS, rigSkillEmbedRoot)
		if err != nil {
			bundledSkill.err = fmt.Errorf("opening embedded rig skill: %w", err)
			return
		}
		hash, count, err := hashSkillFS(sub)
		if err != nil {
			bundledSkill.err = fmt.Errorf("hashing embedded rig skill: %w", err)
			return
		}
		bundledSkill = bundledRigSkillInfo{
			tree:  sub,
			hash:  hash,
			count: count,
		}
	})
	return bundledSkill.tree, bundledSkill.hash, bundledSkill.count, bundledSkill.err
}

// hashSkillFS computes a deterministic SHA-256 over all regular files in fsys,
// sorted by slash-separated relative path with length-framed contents.
func hashSkillFS(fsys fs.FS) (string, int, error) {
	var paths []string
	err := fs.WalkDir(fsys, ".", func(p string, d fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		if p == "." {
			return nil
		}
		if d.IsDir() {
			return nil
		}
		if d.Type()&fs.ModeSymlink != 0 || !d.Type().IsRegular() {
			return fmt.Errorf("non-regular file in skill tree: %s", p)
		}
		paths = append(paths, p)
		return nil
	})
	if err != nil {
		return "", 0, err
	}
	sort.Strings(paths)
	h := sha256.New()
	for _, rel := range paths {
		data, err := fs.ReadFile(fsys, rel)
		if err != nil {
			return "", 0, err
		}
		writeHashEntry(h, rel, data)
	}
	return hex.EncodeToString(h.Sum(nil)), len(paths), nil
}

func writeHashEntry(h interface{ Write([]byte) (int, error) }, rel string, data []byte) {
	_, _ = h.Write([]byte(rel))
	_, _ = h.Write([]byte{0})
	_, _ = h.Write([]byte(strconv.FormatInt(int64(len(data)), 10)))
	_, _ = h.Write([]byte{0})
	_, _ = h.Write(data)
	_, _ = h.Write([]byte{'\n'})
}

// inspectInstalledSkill checks targetDir without following symlinks.
// Returns (status, installedHash, err) where status is "not_installed",
// "up_to_date", or "update_available".
func inspectInstalledSkill(targetDir, bundledHash string) (string, string, error) {
	info, err := os.Lstat(targetDir)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return "not_installed", "", nil
		}
		return "", "", err
	}
	if info.Mode()&os.ModeSymlink != 0 {
		return "", "", codedError("checking rig skill", codeSkillPathInvalid, errors.New("target path is a symlink"))
	}
	if !info.IsDir() {
		return "", "", codedError("checking rig skill", codeSkillPathInvalid, errors.New("target path is not a directory"))
	}

	hash, regularOnly, err := hashInstalledSkillDir(targetDir)
	if err != nil {
		return "", "", err
	}
	if regularOnly && hash == bundledHash {
		return "up_to_date", hash, nil
	}
	return "update_available", hash, nil
}

// hashInstalledSkillDir hashes all regular files under root without following
// symlinks. If a symlink or non-regular file is encountered inside root, it
// reports regularOnly=false and hash="" without following the entry.
func hashInstalledSkillDir(root string) (string, bool, error) {
	var relPaths []string
	regularOnly := true
	err := filepath.WalkDir(root, func(p string, d fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		if p == root {
			return nil
		}
		if d.Type()&os.ModeSymlink != 0 {
			regularOnly = false
			return nil
		}
		if d.IsDir() {
			return nil
		}
		if !d.Type().IsRegular() {
			regularOnly = false
			return nil
		}
		rel, err := filepath.Rel(root, p)
		if err != nil {
			return err
		}
		relPaths = append(relPaths, filepath.ToSlash(rel))
		return nil
	})
	if err != nil {
		return "", false, err
	}
	if !regularOnly {
		return "", false, nil
	}
	sort.Strings(relPaths)
	h := sha256.New()
	for _, rel := range relPaths {
		full := filepath.Join(root, filepath.FromSlash(rel))
		info, err := os.Lstat(full)
		if err != nil {
			return "", false, err
		}
		if info.Mode()&os.ModeSymlink != 0 || !info.Mode().IsRegular() {
			return "", false, nil
		}
		data, err := os.ReadFile(full)
		if err != nil {
			return "", false, err
		}
		writeHashEntry(h, rel, data)
	}
	return hex.EncodeToString(h.Sum(nil)), true, nil
}

func skillPresetsForHome(homeDir string) []RigSkillPreset {
	return []RigSkillPreset{
		{ID: "agents", Label: "~/.agents/skills (Default)", Path: filepath.Join(homeDir, ".agents", "skills")},
		{ID: "claude", Label: "~/.claude/skills", Path: filepath.Join(homeDir, ".claude", "skills")},
		{ID: "codex", Label: "~/.codex/skills", Path: filepath.Join(homeDir, ".codex", "skills")},
	}
}

func skillDisplayPresets() []RigSkillPreset {
	return []RigSkillPreset{
		{ID: "agents", Label: "~/.agents/skills (Default)", Path: "~/.agents/skills"},
		{ID: "claude", Label: "~/.claude/skills", Path: "~/.claude/skills"},
		{ID: "codex", Label: "~/.codex/skills", Path: "~/.codex/skills"},
	}
}

// resolveSkillParentDir expands ~ using homeDir, cleans the path, and rejects
// empty, NUL-containing, relative, other-user tilde, or filesystem root paths.
func resolveSkillParentDir(raw, homeDir string) (string, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return "", codedError("resolving skills directory", codeSkillPathInvalid, errors.New("skills directory path is empty"))
	}
	if strings.ContainsRune(trimmed, 0) {
		return "", codedError("resolving skills directory", codeSkillPathInvalid, errors.New("skills directory path contains invalid characters"))
	}
	expanded := trimmed
	if trimmed == "~" {
		expanded = homeDir
	} else if strings.HasPrefix(trimmed, "~/") || strings.HasPrefix(trimmed, `~\`) {
		expanded = filepath.Join(homeDir, trimmed[2:])
	} else if strings.HasPrefix(trimmed, "~") {
		return "", codedError("resolving skills directory", codeSkillPathInvalid, errors.New("use ~/ or an absolute path"))
	}
	if !filepath.IsAbs(expanded) {
		return "", codedError("resolving skills directory", codeSkillPathInvalid, errors.New("skills directory must be an absolute path or start with ~/"))
	}
	clean := filepath.Clean(expanded)
	if filepath.Dir(clean) == clean {
		return "", codedError("resolving skills directory", codeSkillPathInvalid, errors.New("cannot install directly into the filesystem root"))
	}
	return clean, nil
}

// validateParentForInstall checks that an existing parentDir (and any existing
// targetDir beneath it) is not a symlink or regular file.
func validateParentForInstall(parentDir string) (targetDir string, exists bool, err error) {
	if pInfo, statErr := os.Lstat(parentDir); statErr == nil {
		if pInfo.Mode()&os.ModeSymlink != 0 {
			return "", false, codedError("installing rig skill", codeSkillPathInvalid, errors.New("skills directory cannot be a symlink"))
		}
		if !pInfo.IsDir() {
			return "", false, codedError("installing rig skill", codeSkillPathInvalid, errors.New("skills directory path is a file, not a directory"))
		}
	} else if !errors.Is(statErr, os.ErrNotExist) {
		return "", false, statErr
	}

	targetDir = filepath.Join(parentDir, rigSkillName)
	if filepath.Dir(targetDir) != parentDir || filepath.Base(targetDir) != rigSkillName {
		return "", false, codedError("installing rig skill", codeSkillPathInvalid, errors.New("invalid skill target path"))
	}
	if tInfo, statErr := os.Lstat(targetDir); statErr == nil {
		if tInfo.Mode()&os.ModeSymlink != 0 {
			return "", false, codedError("installing rig skill", codeSkillPathInvalid, errors.New("existing marasi-rig-ui path is a symlink and will not be replaced"))
		}
		if !tInfo.IsDir() {
			return "", false, codedError("installing rig skill", codeSkillPathInvalid, errors.New("existing marasi-rig-ui path is a file, not a directory"))
		}
		exists = true
	} else if !errors.Is(statErr, os.ErrNotExist) {
		return "", false, statErr
	}
	return targetDir, exists, nil
}

type skillInstallOps struct {
	writeFile func(name string, data []byte, perm os.FileMode) error
	rename    func(oldpath, newpath string) error
}

func defaultSkillInstallOps() skillInstallOps {
	return skillInstallOps{
		writeFile: os.WriteFile,
		rename:    os.Rename,
	}
}

// atomicInstallSkillDir writes the embedded skill tree into a staging temp
// directory inside parentDir and swaps it into <parentDir>/marasi-rig-ui.
// On any error, temp directories are cleaned up and an existing target is restored.
func atomicInstallSkillDir(tree fs.FS, parentDir string, overwrite bool, ops skillInstallOps) (targetDir string, replaced bool, err error) {
	targetDir, exists, err := validateParentForInstall(parentDir)
	if err != nil {
		return "", false, err
	}
	if exists && !overwrite {
		return "", false, codedError("installing rig skill", codeSkillAlreadyExists, fmt.Errorf("%s already exists", targetDir))
	}

	if err := os.MkdirAll(parentDir, 0o755); err != nil {
		return "", false, fmt.Errorf("creating skills directory: %w", err)
	}
	// Re-check after MkdirAll in case an intermediate component was not a directory or symlink.
	if pInfo, statErr := os.Lstat(parentDir); statErr != nil {
		return "", false, statErr
	} else if pInfo.Mode()&os.ModeSymlink != 0 || !pInfo.IsDir() {
		return "", false, codedError("installing rig skill", codeSkillPathInvalid, errors.New("skills directory must be a real directory"))
	}

	stagingDir, err := os.MkdirTemp(parentDir, ".marasi-rig-ui-staging-*")
	if err != nil {
		return "", false, fmt.Errorf("creating staging directory: %w", err)
	}
	stagingKept := false
	defer func() {
		if !stagingKept {
			_ = os.RemoveAll(stagingDir)
		}
	}()

	if err := copySkillTreeToDir(tree, stagingDir, ops.writeFile); err != nil {
		return "", false, err
	}

	if !exists {
		if err := ops.rename(stagingDir, targetDir); err != nil {
			return "", false, fmt.Errorf("moving staged skill into place: %w", err)
		}
		stagingKept = true
		return targetDir, false, nil
	}

	// Cross-platform atomic replacement: move the existing target into a
	// sibling temp directory, move staging into target, and roll back if the
	// second rename fails.
	backupParent, err := os.MkdirTemp(parentDir, ".marasi-rig-ui-backup-*")
	if err != nil {
		return "", false, fmt.Errorf("creating backup directory: %w", err)
	}
	defer func() {
		_ = os.RemoveAll(backupParent)
	}()
	backupDir := filepath.Join(backupParent, rigSkillName)

	if err := ops.rename(targetDir, backupDir); err != nil {
		return "", false, fmt.Errorf("backing up existing skill: %w", err)
	}
	if err := ops.rename(stagingDir, targetDir); err != nil {
		_ = ops.rename(backupDir, targetDir)
		return "", false, fmt.Errorf("replacing skill directory: %w", err)
	}
	stagingKept = true
	return targetDir, true, nil
}

func copySkillTreeToDir(tree fs.FS, stagingDir string, writeFile func(string, []byte, os.FileMode) error) error {
	cleanStaging := filepath.Clean(stagingDir)
	prefix := cleanStaging + string(filepath.Separator)
	return fs.WalkDir(tree, ".", func(p string, d fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		if p == "." {
			return nil
		}
		if !fs.ValidPath(p) {
			return codedError("installing rig skill", codeSkillPathInvalid, fmt.Errorf("invalid embedded path %q", p))
		}
		dest := filepath.Join(cleanStaging, filepath.FromSlash(p))
		if !strings.HasPrefix(dest, prefix) {
			return codedError("installing rig skill", codeSkillPathInvalid, fmt.Errorf("embedded path escapes target: %q", p))
		}
		if d.IsDir() {
			return os.MkdirAll(dest, 0o755)
		}
		if d.Type()&fs.ModeSymlink != 0 || !d.Type().IsRegular() {
			return codedError("installing rig skill", codeSkillPathInvalid, fmt.Errorf("unexpected non-regular embedded entry: %q", p))
		}
		data, err := fs.ReadFile(tree, p)
		if err != nil {
			return fmt.Errorf("reading embedded file %s: %w", p, err)
		}
		if err := os.MkdirAll(filepath.Dir(dest), 0o755); err != nil {
			return fmt.Errorf("creating directory for %s: %w", p, err)
		}
		if err := writeFile(dest, data, 0o644); err != nil {
			return fmt.Errorf("writing %s: %w", p, err)
		}
		return nil
	})
}

// buildRigSkillZip generates a deterministic zip archive of the embedded
// marasi-rig-ui tree rooted at "marasi-rig-ui/".
func buildRigSkillZip() ([]byte, error) {
	rigSkillZipOnce.Do(func() {
		tree, _, _, err := getBundledRigSkill()
		if err != nil {
			rigSkillZipErr = err
			return
		}
		rigSkillZipData, rigSkillZipErr = zipSkillFS(tree, rigSkillName)
	})
	return rigSkillZipData, rigSkillZipErr
}

func zipSkillFS(tree fs.FS, topDir string) ([]byte, error) {
	var paths []string
	err := fs.WalkDir(tree, ".", func(p string, d fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		if p == "." || d.IsDir() {
			return nil
		}
		if !fs.ValidPath(p) || d.Type()&fs.ModeSymlink != 0 || !d.Type().IsRegular() {
			return fmt.Errorf("invalid embedded skill entry: %s", p)
		}
		paths = append(paths, p)
		return nil
	})
	if err != nil {
		return nil, err
	}
	sort.Strings(paths)

	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	for _, rel := range paths {
		data, err := fs.ReadFile(tree, rel)
		if err != nil {
			_ = zw.Close()
			return nil, err
		}
		hdr := &zip.FileHeader{
			Name:     topDir + "/" + rel,
			Method:   zip.Deflate,
			Modified: time.Unix(0, 0).UTC(),
		}
		hdr.SetMode(0o644)
		w, err := zw.CreateHeader(hdr)
		if err != nil {
			_ = zw.Close()
			return nil, err
		}
		if _, err := w.Write(data); err != nil {
			_ = zw.Close()
			return nil, err
		}
	}
	if err := zw.Close(); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

// rigSkillZipHandler serves GET/HEAD /skills/marasi-rig-ui.zip for -tags server
// builds so browser users can download the embedded skill tree directly.
func rigSkillZipHandler(next http.Handler) http.Handler {
	return http.HandlerFunc(func(rw http.ResponseWriter, req *http.Request) {
		if req.URL.Path != rigSkillDownloadURL {
			next.ServeHTTP(rw, req)
			return
		}
		if req.Header.Get("Origin") == "null" {
			http.Error(rw, http.StatusText(http.StatusForbidden), http.StatusForbidden)
			return
		}
		if req.Method != http.MethodGet && req.Method != http.MethodHead {
			rw.Header().Set("Allow", "GET, HEAD")
			http.Error(rw, http.StatusText(http.StatusMethodNotAllowed), http.StatusMethodNotAllowed)
			return
		}
		archive, err := buildRigSkillZip()
		if err != nil {
			http.Error(rw, "failed to build skill archive", http.StatusInternalServerError)
			return
		}
		_, bundledHash, _, _ := getBundledRigSkill()
		rw.Header().Set("Content-Type", "application/zip")
		rw.Header().Set("Content-Disposition", fmt.Sprintf("attachment; filename=%q", rigSkillName+".zip"))
		rw.Header().Set("Content-Length", strconv.Itoa(len(archive)))
		rw.Header().Set("Cache-Control", "no-store")
		rw.Header().Set("X-Content-Type-Options", "nosniff")
		if bundledHash != "" {
			rw.Header().Set("X-Marasi-Skill-SHA256", bundledHash)
		}
		rw.WriteHeader(http.StatusOK)
		if req.Method == http.MethodGet {
			_, _ = rw.Write(archive)
		}
	})
}

func (a *App) homeDir() (string, error) {
	if a.userHomeDir != nil {
		return a.userHomeDir()
	}
	return os.UserHomeDir()
}

// GetRigSkillStatus reports the bundled marasi-rig-ui skill metadata and, on
// desktop builds, whether parentDir (defaulting to ~/.agents/skills) already
// has the skill installed and whether its content hash matches.
func (a *App) GetRigSkillStatus(parentDir string) (RigSkillStatus, error) {
	_, bundledHash, fileCount, err := getBundledRigSkill()
	if err != nil {
		return RigSkillStatus{}, err
	}
	if mobileApp {
		return RigSkillStatus{
			Name:        rigSkillName,
			Mode:        "mobile",
			BundledHash: bundledHash,
			FileCount:   fileCount,
		}, nil
	}
	if serverBuild {
		return RigSkillStatus{
			Name:        rigSkillName,
			Mode:        "server",
			ParentDir:   "~/.agents/skills",
			InstallPath: "~/.agents/skills/" + rigSkillName,
			Status:      "not_installed",
			BundledHash: bundledHash,
			FileCount:   fileCount,
			Presets:     skillDisplayPresets(),
			DownloadURL: rigSkillDownloadURL,
		}, nil
	}

	home, err := a.homeDir()
	if err != nil {
		return RigSkillStatus{}, fmt.Errorf("finding home directory: %w", err)
	}
	presets := skillPresetsForHome(home)
	if strings.TrimSpace(parentDir) == "" {
		parentDir = presets[0].Path
	}
	resolvedParent, err := resolveSkillParentDir(parentDir, home)
	if err != nil {
		return RigSkillStatus{}, err
	}
	targetDir := filepath.Join(resolvedParent, rigSkillName)
	status, installedHash, err := inspectInstalledSkill(targetDir, bundledHash)
	if err != nil {
		return RigSkillStatus{}, err
	}
	return RigSkillStatus{
		Name:          rigSkillName,
		Mode:          "desktop",
		ParentDir:     resolvedParent,
		InstallPath:   targetDir,
		Status:        status,
		BundledHash:   bundledHash,
		InstalledHash: installedHash,
		FileCount:     fileCount,
		Presets:       presets,
	}, nil
}

// InstallRigSkill installs the embedded marasi-rig-ui skill atomically into
// <parentDir>/marasi-rig-ui on desktop builds. When the target already exists,
// overwrite must be true or the call fails with skill_already_exists.
func (a *App) InstallRigSkill(parentDir string, overwrite bool) (RigSkillInstallResult, error) {
	return a.installRigSkillWithOps(parentDir, overwrite, defaultSkillInstallOps())
}

func (a *App) installRigSkillWithOps(parentDir string, overwrite bool, ops skillInstallOps) (RigSkillInstallResult, error) {
	if mobileApp || serverBuild {
		return RigSkillInstallResult{}, codedError(
			"installing rig skill",
			codeSkillInstallUnsupported,
			errors.New("direct skill installation is only available in the desktop app"),
		)
	}
	tree, bundledHash, fileCount, err := getBundledRigSkill()
	if err != nil {
		return RigSkillInstallResult{}, err
	}
	home, err := a.homeDir()
	if err != nil {
		return RigSkillInstallResult{}, fmt.Errorf("finding home directory: %w", err)
	}
	if strings.TrimSpace(parentDir) == "" {
		parentDir = filepath.Join(home, ".agents", "skills")
	}
	resolvedParent, err := resolveSkillParentDir(parentDir, home)
	if err != nil {
		return RigSkillInstallResult{}, err
	}
	targetDir, replaced, err := atomicInstallSkillDir(tree, resolvedParent, overwrite, ops)
	if err != nil {
		return RigSkillInstallResult{}, err
	}
	return RigSkillInstallResult{
		ParentDir:   resolvedParent,
		InstallPath: targetDir,
		BundledHash: bundledHash,
		FileCount:   fileCount,
		Replaced:    replaced,
	}, nil
}

// BrowseRigSkillDirectory opens a native folder picker for choosing a parent
// skills directory on desktop builds. Returns "" when cancelled.
func (a *App) BrowseRigSkillDirectory() (string, error) {
	if mobileApp || serverBuild {
		return "", codedError(
			"choosing skills directory",
			codeSkillInstallUnsupported,
			errors.New("folder picker is only available in the desktop app"),
		)
	}
	return a.openFileDialog(openDialogOptions{
		Title:  "Choose skills directory",
		Folder: true,
	})
}
