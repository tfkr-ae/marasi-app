package main

import "fmt"

// The Marasi CLI's app config keys. They are read from the document on
// demand rather than parsed into Config at load, so they stay apart from
// the other settings.
const (
	// cliPathKey is the CLI the researcher set or the app installed; ""
	// for none, which uses marasi on PATH.
	cliPathKey = "cli_path"
	// cliPathSourceKey says where cli_path came from: "custom" (set by the
	// researcher) or "installed" (installed by the app).
	cliPathSourceKey = "cli_path_source"
)

// Where a CLI was found.
const (
	cliSourceCustom    = "custom"
	cliSourceInstalled = "installed"
	cliSourcePath      = "path"
)

// savedCLIPath is the CLI path in app config.
type savedCLIPath struct {
	Path   string
	Source string
}

// cliPath is the saved CLI path, if any, read in a single config parse.
func (cfg *Config) cliPath() savedCLIPath {
	cfg.mu.Lock()
	defer cfg.mu.Unlock()
	doc, err := readConfigDocument(cfg.path())
	if err != nil {
		return savedCLIPath{}
	}
	pathNode := documentValue(doc, cliPathKey)
	if pathNode == nil || pathNode.Value == "" {
		return savedCLIPath{}
	}
	source := cliSourceCustom
	if sourceNode := documentValue(doc, cliPathSourceKey); sourceNode != nil && sourceNode.Value == cliSourceInstalled {
		source = cliSourceInstalled
	}
	return savedCLIPath{Path: pathNode.Value, Source: source}
}

// setCLIPath saves the CLI path and where it came from; an empty path
// clears it.
func (cfg *Config) setCLIPath(saved savedCLIPath) error {
	cfg.mu.Lock()
	defer cfg.mu.Unlock()
	if err := writeConfigKeys(cfg.path(), map[string]any{cliPathKey: saved.Path, cliPathSourceKey: saved.Source}); err != nil {
		return fmt.Errorf("saving the Marasi CLI path: %w", err)
	}
	return nil
}
