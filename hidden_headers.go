package main

import (
	"fmt"
	"log"
	"slices"
	"strconv"
	"strings"

	"go.yaml.in/yaml/v3"
)

// Hidden headers collapse noisy HTTP headers in request and response editors
// without altering the underlying message text. The app default and enabled
// flag live under `hidden_headers` in marasi_appconfig.yaml (omitted while at
// the defaults, as rail_order and update_settings are); a project that edits
// its own list keeps it in the service client setting `editor.hidden_headers`
// and stops following the app default until reset
// (docs/adr/2026-10-16-app-defaults-with-project-overrides.md).
const hiddenHeadersConfigKey = "hidden_headers"

// HiddenHeadersConfig holds the app-wide toggle and default header rules.
type HiddenHeadersConfig struct {
	Enabled bool     `yaml:"enabled"`
	Headers []string `yaml:"headers"`
}

// seededHiddenHeaders is the default unified list of noisy request and
// response headers hidden in HTTP editors. Security-relevant headers (Host,
// Cookie, Set-Cookie, Authorization, Origin, Referer, Content-Type, Location,
// CORS, CSP, X-Forwarded-*, Server, X-Powered-By, and HTTP/2 :pseudo-headers)
// are intentionally left visible.
var seededHiddenHeaders = []string{
	"sec-ch-ua*",
	"sec-fetch-*",
	"accept-language",
	"accept-encoding",
	"priority",
	"upgrade-insecure-requests",
	"dnt",
	"te",
	"pragma",
	"connection",
	"keep-alive",
	"accept-ranges",
	"date",
	"etag",
	"last-modified",
	"expires",
	"age",
	"vary",
	"nel",
	"report-to",
	"reporting-endpoints",
	"alt-svc",
	"server-timing",
	"cf-ray",
	"cf-cache-status",
	"x-amz-request-id",
	"x-amz-id-2",
}

func defaultHiddenHeadersConfig() HiddenHeadersConfig {
	return HiddenHeadersConfig{
		Enabled: true,
		Headers: slices.Clone(seededHiddenHeaders),
	}
}

func cloneHiddenHeadersConfig(cfg HiddenHeadersConfig) HiddenHeadersConfig {
	headers := slices.Clone(cfg.Headers)
	if headers == nil {
		headers = []string{}
	}
	return HiddenHeadersConfig{
		Enabled: cfg.Enabled,
		Headers: headers,
	}
}

// isHeaderTokenChar reports whether c is an RFC 9110 tchar (lowercased) other
// than '*', which is validated separately as a trailing prefix wildcard.
func isHeaderTokenChar(c byte) bool {
	if (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') {
		return true
	}
	switch c {
	case '!', '#', '$', '%', '&', '\'', '+', '-', '.', '^', '_', '`', '|', '~':
		return true
	}
	return false
}

// normalizeHiddenHeader normalizes one header rule: trims whitespace, strips
// an optional trailing ':', lowercases, and validates it as an exact header
// name (optionally starting with ':' for HTTP/2 pseudo-headers) or a prefix
// wildcard ending in '*' with at least one token character before '*'.
func normalizeHiddenHeader(raw string) (string, error) {
	value := strings.ToLower(strings.TrimSpace(raw))
	value = strings.TrimSuffix(value, ":")
	if value == "" {
		return "", fmt.Errorf("invalid hidden header %q: header name cannot be empty", raw)
	}
	body := value
	if strings.HasPrefix(body, ":") {
		body = body[1:]
	}
	hasWildcard := strings.HasSuffix(body, "*")
	if hasWildcard {
		body = body[:len(body)-1]
	}
	if body == "" {
		return "", fmt.Errorf("invalid hidden header %q: need at least one character before *", raw)
	}
	for i := 0; i < len(body); i++ {
		if body[i] == '*' {
			return "", fmt.Errorf("invalid hidden header %q: * may only appear at the end as a prefix wildcard", raw)
		}
		if !isHeaderTokenChar(body[i]) {
			return "", fmt.Errorf("invalid hidden header %q: invalid header name character %q", raw, body[i])
		}
	}
	return value, nil
}

// normalizeHiddenHeaders validates, lowercases and deduplicates a list of
// header rules, preserving first occurrence. It returns an empty non-nil slice
// when empty so YAML writes `[]`.
func normalizeHiddenHeaders(values []string) ([]string, error) {
	out := make([]string, 0, len(values))
	seen := make(map[string]struct{}, len(values))
	for _, value := range values {
		norm, err := normalizeHiddenHeader(value)
		if err != nil {
			return nil, err
		}
		if _, dup := seen[norm]; dup {
			continue
		}
		seen[norm] = struct{}{}
		out = append(out, norm)
	}
	return out, nil
}

// parseHiddenHeaders reads the `hidden_headers` mapping from marasi_appconfig.yaml.
// Missing keys take their defaults; an unusable section logs a warning, leaves
// the file untouched, and falls back to the defaults.
func parseHiddenHeaders(node *yaml.Node) HiddenHeadersConfig {
	def := defaultHiddenHeadersConfig()
	if node == nil {
		return def
	}
	if node.Kind != yaml.MappingNode {
		log.Printf("[!] %s section unusable, using default: expected a mapping", hiddenHeadersConfigKey)
		return def
	}
	out := def
	for i := 0; i+1 < len(node.Content); i += 2 {
		key := node.Content[i].Value
		val := node.Content[i+1]
		switch key {
		case "enabled":
			on, err := strconv.ParseBool(val.Value)
			if val.Kind != yaml.ScalarNode || err != nil {
				log.Printf("[!] %s.enabled is not true or false, using default", hiddenHeadersConfigKey)
				return def
			}
			out.Enabled = on
		case "headers":
			if val.Kind != yaml.SequenceNode {
				log.Printf("[!] %s.headers is not a list, using default", hiddenHeadersConfigKey)
				return def
			}
			raw := make([]string, 0, len(val.Content))
			for j, elem := range val.Content {
				if elem.Kind != yaml.ScalarNode || elem.Tag != "!!str" {
					log.Printf("[!] %s.headers entry %d is not a string, using default", hiddenHeadersConfigKey, j+1)
					return def
				}
				raw = append(raw, elem.Value)
			}
			normalized, err := normalizeHiddenHeaders(raw)
			if err != nil {
				log.Printf("[!] %s.headers unusable, using default: %v", hiddenHeadersConfigKey, err)
				return def
			}
			out.Headers = normalized
		}
	}
	return out
}

func isDefaultHiddenHeaders(cfg HiddenHeadersConfig) bool {
	return cfg.Enabled && slices.Equal(cfg.Headers, seededHiddenHeaders)
}

func (cfg *Config) persistHiddenHeaders(next HiddenHeadersConfig) error {
	if isDefaultHiddenHeaders(next) {
		if err := deleteConfigKeys(cfg.path(), hiddenHeadersConfigKey); err != nil {
			return err
		}
	} else {
		if err := writeConfigKeys(cfg.path(), map[string]any{hiddenHeadersConfigKey: next}); err != nil {
			return err
		}
	}
	cfg.hiddenHeaders = cloneHiddenHeadersConfig(next)
	return nil
}

// GetHiddenHeadersConfig returns the app-wide hidden headers toggle and default
// header list.
func (a *App) GetHiddenHeadersConfig() HiddenHeadersConfig {
	a.Config.mu.Lock()
	defer a.Config.mu.Unlock()
	return cloneHiddenHeadersConfig(a.Config.hiddenHeaders)
}

// SetHiddenHeadersEnabled turns noisy-header hiding on or off across HTTP
// editors and persists the choice.
func (a *App) SetHiddenHeadersEnabled(enabled bool) (HiddenHeadersConfig, error) {
	cfg := a.Config
	cfg.mu.Lock()
	defer cfg.mu.Unlock()
	next := cloneHiddenHeadersConfig(cfg.hiddenHeaders)
	next.Enabled = enabled
	if err := cfg.persistHiddenHeaders(next); err != nil {
		return cloneHiddenHeadersConfig(cfg.hiddenHeaders), fmt.Errorf("saving hidden headers toggle: %w", err)
	}
	return cloneHiddenHeadersConfig(cfg.hiddenHeaders), nil
}

// SetDefaultHiddenHeaders replaces the app-wide default hidden header list.
func (a *App) SetDefaultHiddenHeaders(headers []string) (HiddenHeadersConfig, error) {
	normalized, err := normalizeHiddenHeaders(headers)
	if err != nil {
		return a.GetHiddenHeadersConfig(), err
	}
	cfg := a.Config
	cfg.mu.Lock()
	defer cfg.mu.Unlock()
	next := cloneHiddenHeadersConfig(cfg.hiddenHeaders)
	next.Headers = normalized
	if err := cfg.persistHiddenHeaders(next); err != nil {
		return cloneHiddenHeadersConfig(cfg.hiddenHeaders), fmt.Errorf("saving default hidden headers: %w", err)
	}
	return cloneHiddenHeadersConfig(cfg.hiddenHeaders), nil
}

// ResetDefaultHiddenHeaders restores the app-wide default hidden header list
// back to the seeded list while preserving the enabled toggle.
func (a *App) ResetDefaultHiddenHeaders() (HiddenHeadersConfig, error) {
	cfg := a.Config
	cfg.mu.Lock()
	defer cfg.mu.Unlock()
	next := cloneHiddenHeadersConfig(cfg.hiddenHeaders)
	next.Headers = slices.Clone(seededHiddenHeaders)
	if err := cfg.persistHiddenHeaders(next); err != nil {
		return cloneHiddenHeadersConfig(cfg.hiddenHeaders), fmt.Errorf("resetting default hidden headers: %w", err)
	}
	return cloneHiddenHeadersConfig(cfg.hiddenHeaders), nil
}
