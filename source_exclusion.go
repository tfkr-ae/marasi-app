package main

import (
	"fmt"
	"slices"

	"go.yaml.in/yaml/v3"
)

// The source exclusion hides pairs by how they were sent (GLOSSARY Source).
// It is stored as the content-type exclusion is (content_type_exclusion.go),
// apart from it: the app default in the app config, and a project's own
// choice as the service client setting ledger.source_exclusion.
const sourceExclusionConfigKey = "ledger_source_exclusion"

// hideableSources are the sources Marasi can leave out of a read.
var hideableSources = []string{"armory", "launchpad", "rig"}

// seededSourceExclusion is the app default until the researcher changes it.
var seededSourceExclusion = []string{"armory"}

// checkSources refuses a source Marasi can't leave out: it would fail every
// traffic read. It returns an empty list rather than nil, so hiding no source
// stores as [], a choice.
func checkSources(values []string) ([]string, error) {
	sources := make([]string, len(values))
	for i, value := range values {
		if !slices.Contains(hideableSources, value) {
			return nil, fmt.Errorf("invalid source exclusion %q: want one of %q", value, hideableSources)
		}
		sources[i] = value
	}
	return sources, nil
}

// parseSourceExclusion reads the app default from its config node.
func parseSourceExclusion(node *yaml.Node) ([]string, error) {
	var values []string
	if err := node.Decode(&values); err != nil {
		return nil, err
	}
	return checkSources(values)
}

// GetDefaultSourceExclusion returns the sources hidden by default.
func (a *App) GetDefaultSourceExclusion() []string {
	a.Config.mu.Lock()
	defer a.Config.mu.Unlock()
	return slices.Clone(a.Config.sourceExclusion)
}

// SetDefaultSourceExclusion replaces the sources hidden by default, which
// every project without its own choice follows.
func (a *App) SetDefaultSourceExclusion(values []string) error {
	sources, err := checkSources(values)
	if err != nil {
		return err
	}
	cfg := a.Config
	cfg.mu.Lock()
	defer cfg.mu.Unlock()
	if err := writeConfigKeys(cfg.path(), map[string]any{sourceExclusionConfigKey: sources}); err != nil {
		return fmt.Errorf("saving default source exclusion: %w", err)
	}
	cfg.sourceExclusion = sources
	return nil
}
