package main

import (
	"errors"
	"fmt"
	"net"
	"net/netip"
	"net/url"
	"path/filepath"
	"slices"
	"strings"

	"github.com/tfkr-ae/marasi/chrome"
)

// Codes the frontend reads from a refused Start Chrome ("<what>: <code>: <cause>").
const (
	// listenerInactive: the connection's proxy listener is stopped.
	listenerInactive = "listener_inactive"
	// listenerLoopback: a remote connection's proxy listener binds that
	// host's loopback only, so Chrome on this machine can't reach it.
	listenerLoopback = "listener_loopback"
)

var (
	errListenerInactive = errors.New("the proxy listener is stopped")
	errListenerLoopback = errors.New("the remote proxy listener binds loopback only")
)

// ChromeStart is what Start Chrome needs from the frontend: the profile, the
// active connection, and what the frontend read through its service client,
// the proxy listener ("host:port" from GET /listener/status, "" when it is
// stopped) and the SPKI hash of GET /certificate.
type ChromeStart struct {
	Profile        string `json:"profile"`
	ConnectionID   string `json:"connectionID"`
	ConnectionName string `json:"connectionName"` // its display name, for a refusal
	ConnectionKind string `json:"connectionKind"` // "local" or "remote"
	ConnectionURL  string `json:"connectionURL"`
	ProxyListener  string `json:"proxyListener"`
	SPKIHash       string `json:"spkiHash"`
}

// chromeOwner is the connection a Chrome profile was last started for.
type chromeOwner struct {
	id, name string
}

// ChromeLaunch is one Chrome start, as the launcher takes it.
type ChromeLaunch struct {
	Address   string
	Port      string
	SPKIHash  string
	ConfigDir string
	Profile   string
	Paths     []chrome.PathConfig
}

// launchWithMarasi starts Chrome through the Marasi library's launcher. The
// app opens a window for the user, so it asks for no CDP endpoint.
func launchWithMarasi(launch ChromeLaunch) error {
	return chrome.NewLauncher(
		chrome.WithProxy(launch.Address, launch.Port),
		chrome.WithSPKIHash(launch.SPKIHash),
		chrome.WithConfigDir(launch.ConfigDir),
		chrome.WithProfile(launch.Profile),
		chrome.WithCustomPaths(launch.Paths),
	).Start()
}

// StartBrowser starts Chrome on this machine aimed at the connection's
// proxy listener and pinned to its certificate's SPKI hash. Chrome's paths
// and profiles are this machine's, in Marasi's marasi_config.yaml
// (chrome_config.go), whatever the connection. It never calls the service's
// POST /chrome/start. A profile still running for another connection is
// refused (codeChromeProfileInUse): Chrome would hand the start to the
// running browser, and the traffic would go to that connection's proxy.
func (a *App) StartBrowser(start ChromeStart) error {
	address, port, err := chromeProxy(start)
	if err != nil {
		return err
	}
	if start.SPKIHash == "" {
		return errors.New("starting Chrome: the certificate has no SPKI hash")
	}
	profile := strings.TrimSpace(start.Profile)
	if profile == "" {
		profile = "default-profile"
	}
	if _, err := validProfileName(profile); err != nil {
		return fmt.Errorf("starting Chrome: %w", err)
	}
	settings, err := a.withChromeSettings(nil)
	if err != nil {
		return fmt.Errorf("starting Chrome: %w", err)
	}
	if profile != "default-profile" && !slices.Contains(settings.profiles, profile) {
		return fmt.Errorf("starting Chrome: profile %s: %w", profile, errChromeNotFound)
	}
	a.chromeOwnersMu.Lock()
	defer a.chromeOwnersMu.Unlock()
	if owner, ok := a.chromeOwners[profile]; ok && owner.id != start.ConnectionID &&
		chromeProfileRunning(filepath.Join(a.marasiConfigDir, "chrome_profiles", profile)) {
		return codedError("starting Chrome", codeChromeProfileInUse, nil,
			fmt.Errorf("%s is open for %s", chromeProfileName(profile), owner.name))
	}
	launch := ChromeLaunch{
		Address:   address,
		Port:      port,
		SPKIHash:  start.SPKIHash,
		ConfigDir: a.marasiConfigDir,
		Profile:   profile,
		Paths:     settings.paths,
	}
	if err := a.launchChrome(launch); err != nil {
		return codedError("starting Chrome", codeChromeLaunchFailed, nil, err)
	}
	if a.chromeOwners == nil {
		a.chromeOwners = map[string]chromeOwner{}
	}
	a.chromeOwners[profile] = chromeOwner{id: start.ConnectionID, name: start.ConnectionName}
	return nil
}

// chromeProfileName is how a refusal names a profile: "Default" for the
// profile Chrome starts without one.
func chromeProfileName(profile string) string {
	if profile == "default-profile" {
		return "Default"
	}
	return profile
}

// chromeProxy is the address and port Chrome on this machine reaches the
// proxy listener at. A listener on every address is reached at loopback on
// the local connection and at the service's host on a remote one; a remote
// listener on loopback only is refused.
func chromeProxy(start ChromeStart) (address, port string, err error) {
	if start.ProxyListener == "" {
		return "", "", fmt.Errorf("starting Chrome: %s: %w", listenerInactive, errListenerInactive)
	}
	host, port, err := net.SplitHostPort(start.ProxyListener)
	if err != nil {
		return "", "", fmt.Errorf("starting Chrome: reading the proxy listener %q: %w", start.ProxyListener, err)
	}
	remote := start.ConnectionKind == connectionKindRemote
	ip, parseErr := netip.ParseAddr(host)
	switch {
	case host == "" || (parseErr == nil && ip.IsUnspecified()):
		if !remote {
			return "127.0.0.1", port, nil
		}
		serviceURL, err := url.Parse(start.ConnectionURL)
		if err != nil || serviceURL.Hostname() == "" {
			return "", "", fmt.Errorf("starting Chrome: reading the connection address %q", start.ConnectionURL)
		}
		return serviceURL.Hostname(), port, nil
	case remote && (strings.EqualFold(host, "localhost") || (parseErr == nil && ip.IsLoopback())):
		return "", "", fmt.Errorf("starting Chrome: %s: %w", listenerLoopback, errListenerLoopback)
	}
	return host, port, nil
}
