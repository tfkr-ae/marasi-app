package main

import (
	_ "embed"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"sync"

	"github.com/spf13/viper"
)

//go:embed resources/default_test_cases.yml
var defaultTestCasesYAML []byte

// TestCase represents a single security testing objective.
type TestCase struct {
	Title       string `mapstructure:"title"`
	Description string `mapstructure:"description"`
	Category    string `mapstructure:"category"`
}

// TestCaseProfile represents the entire test_cases.yml structure.
type TestCaseProfile struct {
	TestCases []TestCase `mapstructure:"test_cases"`
}

// Config represents the application configuration stored in YAML format.
// It contains settings for the proxy server and user preferences.
type Config struct {
	ConfigDir      string `mapstructure:"config_dir"`
	DesktopOS      string `mapstructure:"desktop_os"`
	VimEnabled     bool   `mapstructure:"vim_enabled"`
	DefaultAddress string `mapstructure:"default_address"` // Default proxy server address
	DefaultPort    string `mapstructure:"default_port"`    // Default proxy server port
	SyntaxMode     string `mapstructure:"syntax_mode"`
	Prettify       bool   `mapstructure:"prettify"`      // Whether read-only request and response panes start prettified
	WrapMode       string `mapstructure:"wrap_mode"`     // "auto", "enabled" or "disabled": whether editors wrap a line too long to wrap quickly
	TextSize       string `mapstructure:"text_size"`     // "small", "default", "large" or "xlarge"; the frontend reads anything else as "default" (frontend/src/lib/textSize.js)
	WhenQuitting   string `mapstructure:"when_quitting"` // "ask", "keep" or "stop": whether quitting stops owned runs (quit_question.go); anything else reads as "ask"
	WindowTabs     string `mapstructure:"window_tabs"`   // "system", "always" or "never": whether macOS opens a new connection window as a tab (window_tabs.go); anything else reads as "system"

	// IOSExtensionInterfaces is whether extension interfaces run in the iOS
	// app. The other apps always run them (interface/mayRun.js).
	IOSExtensionInterfaces bool `mapstructure:"ios_extension_interfaces"`

	// TestCaseProfile holds the parsed test cases profile.
	// Ignored by the main application viper instance.
	TestCaseProfile TestCaseProfile `mapstructure:"-"`

	// mu serializes every write to marasi_appconfig.yaml (flags and
	// keybindings) and guards the fields below.
	mu sync.Mutex
	// v reads the flat preferences. Writes never go through viper: they patch
	// the YAML document on disk (see writeConfigKeys), so sections viper would
	// reformat, such as a preserved invalid keybindings section, stay intact.
	v *viper.Viper
	// keybindings is the saved keybindings section, or the in-memory factory
	// profile when keybindingsProblem is set.
	keybindings        KeybindingConfig
	keybindingsProblem string
	// contentTypeExclusion is the app default content-type exclusion, which
	// projects without their own list follow (docs/adr/2026-10-16-app-defaults-with-project-overrides.md).
	contentTypeExclusion []string
	// sourceExclusion is the app default for the hidden sources, followed the
	// same way (source_exclusion.go).
	sourceExclusion []string
	// hiddenHeaders is the app-wide toggle and default noisy-header list
	// hidden in HTTP request/response editors (hidden_headers.go). Omitted from
	// YAML while at its defaults.
	hiddenHeaders HiddenHeadersConfig
	// highlights is the 8 highlight colours and app labels (highlights.go).
	highlights []Highlight
	// railOrder is the saved app-wide rail order of built-in page ids below
	// Home (rail_order.go). Empty when uncustomized (omitted from YAML).
	railOrder []string
	// interfaceApprovals are the extension interfaces approved on this
	// device, oldest first (interface_approval.go).
	interfaceApprovals []InterfaceApproval
	// interfacesOn and interfacesOff are the package IDs of the interfaces
	// the researcher chose about (interface_start.go).
	interfacesOn  []string
	interfacesOff []string
	// workspaceLayout is the saved sizes of the docks and drawers
	// (workspace_layout.go). Empty when every area is at its defaults.
	workspaceLayout WorkspaceLayout
	// ledgerColumnLayouts is the Ledger's column layout per form factor,
	// "desktop" and "phone" (ledger_column_layout.go). Empty when neither is
	// saved.
	ledgerColumnLayouts map[string]LedgerColumnLayout
	// savedQueries and hiddenBuiltinQueries are the app-wide saved queries
	// and the hidden built-in ids (saved_queries.go).
	savedQueries         []SavedQuery
	hiddenBuiltinQueries []string
	// updateSettings are the update settings (update_settings.go).
	updateSettings UpdateSettings
	// updateChannel is the saved Channel ("release" or "nightly"), or ""
	// when none is saved and the app follows its build channel
	// (update_channel.go). It is never written as a default.
	updateChannel Channel
	// dismissedUpdate is the identity of the dismissed update, "" for none
	// (update_dismiss.go).
	dismissedUpdate string
	// connections are the saved remotes, activeConnection the id the app
	// reaches on start ("" = local), and recentProjects the projects opened
	// per connection id (connections.go).
	connections      []SavedConnection
	activeConnection string
	recentProjects   map[string][]RecentProject
	// ownedRuns is the run_id the app last started per local connection id
	// (owned_runs.go).
	ownedRuns map[string]string
	// openWindows is the connection windows open when the app last saved
	// them, which a launch reopens (window_restore.go).
	openWindows []SavedWindow
}

const appConfigName = "marasi_appconfig"

// iosInterfacesKey is the flag of Config.IOSExtensionInterfaces.
const iosInterfacesKey = "ios_extension_interfaces"

var configDefaults = map[string]any{
	"vim_enabled":     false,
	iosInterfacesKey:  false,
	"default_address": "127.0.0.1",
	"syntax_mode":     "auto",
	"prettify":        true,
	"wrap_mode":       "auto",
	"text_size":       "default",
	"default_port":    "8080",
	whenQuittingKey:   whenQuittingAsk,
	windowTabsKey:     windowTabsSystem,
}

func (cfg *Config) path() string {
	return filepath.Join(cfg.ConfigDir, appConfigName+".yaml")
}

// ToggleFlag toggles a boolean configuration flag and saves the configuration to disk.
func (cfg *Config) ToggleFlag(name string) error {
	cfg.mu.Lock()
	defer cfg.mu.Unlock()
	if !cfg.v.IsSet(name) {
		return fmt.Errorf("checking if %s exists", name)
	}
	return cfg.writeFlag(name, !cfg.v.GetBool(name))
}

// SetFlag sets a configuration flag to a specific value and saves the configuration to disk.
func (cfg *Config) SetFlag(name string, value string) error {
	cfg.mu.Lock()
	defer cfg.mu.Unlock()
	if !cfg.v.IsSet(name) {
		return fmt.Errorf("checking if %s exists", name)
	}
	return cfg.writeFlag(name, value)
}

// writeFlag persists one flag, then updates viper and the struct. On failure
// neither the file nor the in-memory config changes. Callers hold mu.
func (cfg *Config) writeFlag(name string, value any) error {
	if err := writeConfigKeys(cfg.path(), map[string]any{name: value}); err != nil {
		return fmt.Errorf("failed to save configuration: %w", err)
	}
	cfg.v.Set(name, value)
	if err := cfg.v.Unmarshal(cfg); err != nil {
		return fmt.Errorf("unmarshalling config to struct : %w", err)
	}
	return nil
}

func LoadConfig(appConfigDir string) (*Config, error) {
	if err := os.MkdirAll(appConfigDir, 0700); err != nil {
		return nil, fmt.Errorf("creating config dir %s: %w", appConfigDir, err)
	}
	config := &Config{ConfigDir: appConfigDir}

	// Add missing preferences and, on first upgrade, the default keybinding
	// profile. Values already in the file, including an invalid keybindings
	// section, are never rewritten here.
	doc, err := readConfigDocument(config.path())
	if err != nil {
		return nil, fmt.Errorf("reading config file : %w", err)
	}
	missing := map[string]any{}
	for key, value := range configDefaults {
		if documentValue(doc, key) == nil {
			missing[key] = value
		}
	}
	if documentValue(doc, keybindingsKey) == nil {
		missing[keybindingsKey] = factoryKeybindings()
	}
	if documentValue(doc, contentTypeExclusionConfigKey) == nil {
		missing[contentTypeExclusionConfigKey] = seededContentTypeExclusion
	}
	if documentValue(doc, sourceExclusionConfigKey) == nil {
		missing[sourceExclusionConfigKey] = seededSourceExclusion
	}
	if documentValue(doc, highlightsKey) == nil {
		missing[highlightsKey] = defaultHighlights()
	}
	if len(missing) > 0 {
		if err := writeConfigKeys(config.path(), missing); err != nil {
			return nil, fmt.Errorf("writing config file : %w", err)
		}
		if doc, err = readConfigDocument(config.path()); err != nil {
			return nil, fmt.Errorf("reading config file : %w", err)
		}
	}

	config.v = viper.New()
	config.v.SetConfigName(appConfigName)
	config.v.SetConfigType("yaml")
	config.v.AddConfigPath(appConfigDir)
	for key, value := range configDefaults {
		config.v.SetDefault(key, value)
	}
	if err := config.v.ReadInConfig(); err != nil {
		return nil, fmt.Errorf("reading config file : %w", err)
	}
	if err := config.v.Unmarshal(config); err != nil {
		return nil, fmt.Errorf("unmarshalling config to struct : %w", err)
	}
	config.DesktopOS = runtime.GOOS
	config.ConfigDir = appConfigDir

	config.keybindings, err = parseKeybindings(documentValue(doc, keybindingsKey))
	if err != nil {
		config.keybindingsProblem = err.Error()
		config.keybindings = factoryKeybindings()
		log.Printf("[!] keybindings in %s left untouched, using factory shortcuts: %v", config.path(), err)
	}

	config.contentTypeExclusion, err = parseContentTypeExclusion(documentValue(doc, contentTypeExclusionConfigKey))
	if err != nil {
		config.contentTypeExclusion = slices.Clone(seededContentTypeExclusion)
		log.Printf("[!] %s in %s left untouched, using the seeded default: %v", contentTypeExclusionConfigKey, config.path(), err)
	} else if isEarlierSeededExclusion(config.contentTypeExclusion) {
		config.contentTypeExclusion = slices.Clone(seededContentTypeExclusion)
		if err := writeConfigKeys(config.path(), map[string]any{contentTypeExclusionConfigKey: config.contentTypeExclusion}); err != nil {
			log.Printf("[!] updating the seeded %s in %s: %v", contentTypeExclusionConfigKey, config.path(), err)
		}
	}
	config.sourceExclusion, err = parseSourceExclusion(documentValue(doc, sourceExclusionConfigKey))
	if err != nil {
		config.sourceExclusion = slices.Clone(seededSourceExclusion)
		log.Printf("[!] %s in %s left untouched, using the seeded default: %v", sourceExclusionConfigKey, config.path(), err)
	}
	config.hiddenHeaders = parseHiddenHeaders(documentValue(doc, hiddenHeadersConfigKey))
	config.highlights = parseHighlights(documentValue(doc, highlightsKey))
	config.railOrder = parseRailOrder(documentValue(doc, railOrderKey))
	config.interfaceApprovals = parseInterfaceApprovals(documentValue(doc, interfaceApprovalsKey))
	config.interfacesOn = parsePackageIDs(documentValue(doc, interfacesOnKey), interfacesOnKey)
	config.interfacesOff = parsePackageIDs(documentValue(doc, interfacesOffKey), interfacesOffKey)
	config.workspaceLayout = parseWorkspaceLayout(documentValue(doc, workspaceLayoutKey))
	config.ledgerColumnLayouts = parseLedgerColumnLayouts(documentValue(doc, ledgerColumnLayoutKey))
	config.savedQueries = parseSavedQueries(documentValue(doc, savedQueriesKey))
	config.hiddenBuiltinQueries = parseHiddenBuiltins(documentValue(doc, hiddenBuiltinQueriesKey))
	config.updateSettings = parseUpdateSettings(doc)
	config.updateChannel = parseUpdateChannel(documentValue(doc, updateChannelKey))
	config.dismissedUpdate = parseDismissedUpdate(documentValue(doc, dismissedUpdateKey))
	config.connections = parseConnections(documentValue(doc, connectionsKey))
	config.activeConnection = parseActiveConnection(documentValue(doc, activeConnectionKey))
	config.recentProjects = parseRecentProjects(documentValue(doc, recentProjectsKey))
	config.ownedRuns = parseOwnedRuns(documentValue(doc, ownedRunsKey))
	config.openWindows = parseOpenWindows(documentValue(doc, openWindowsKey))

	if err := loadTestCases(appConfigDir, config); err != nil {
		return nil, fmt.Errorf("loading test cases: %w", err)
	}

	return config, nil
}

// loadTestCases handles the extraction and parsing of test_cases.yml
func loadTestCases(dir string, cfg *Config) error {
	tcViper := viper.New()
	tcViper.SetConfigName("test_cases")
	tcViper.SetConfigType("yaml")
	tcViper.AddConfigPath(dir)

	testCasesPath := filepath.Join(dir, "test_cases.yml")

	// Create with default data if missing, using the embedded file.
	if _, err := os.Stat(testCasesPath); os.IsNotExist(err) {
		log.Println("[*] creating default test_cases.yml")
		if err := os.WriteFile(testCasesPath, defaultTestCasesYAML, 0600); err != nil {
			return fmt.Errorf("writing default test_cases.yml: %w", err)
		}
	}

	if err := tcViper.ReadInConfig(); err != nil {
		return fmt.Errorf("reading test_cases.yml: %w", err)
	}

	if err := tcViper.Unmarshal(&cfg.TestCaseProfile); err != nil {
		return fmt.Errorf("unmarshalling test cases profile: %w", err)
	}
	return nil
}
