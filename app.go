package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"aead.dev/minisign"

	"github.com/wailsapp/wails/v3/pkg/application"
)

type App struct {
	// wails is the Wails application the desktop functions call
	// (desktop.go). main sets it; tests leave it nil.
	wails *application.App
	// ctx is the context Wails starts the app with, cancelled at shutdown.
	ctx       context.Context
	emitEvent emitFunc
	// launchChrome starts Chrome with the paths and profiles in Marasi's
	// config (chrome.go). Tests replace it. marasiConfigDir is Marasi's config
	// directory: marasi.db with those paths and profiles
	// (chrome_config.go), and the profiles' user-data directories.
	launchChrome    func(ChromeLaunch) error
	marasiConfigDir string
	Config          *Config
	// chromeOwners is the connection each Chrome profile was last started
	// for, by profile (chrome.go).
	chromeOwnersMu sync.Mutex
	chromeOwners   map[string]chromeOwner
	// messageDialog shows a native message dialog and returns the pressed
	// button. Tests replace it.
	messageDialog func(messageDialogOptions) (string, error)
	// openFileDialog and saveFileDialog show a native file dialog and
	// return the chosen path, "" when the user cancelled. Tests replace them.
	openFileDialog func(openDialogOptions) (string, error)
	saveFileDialog func(saveDialogOptions) (string, error)
	// shareFile, set on iOS and Android (share_file_ios.go,
	// share_file_android.go) and nil on desktop, replaces the save dialog
	// and the write after it: it opens the platform share sheet for a file
	// of these bytes and returns its name (or "" when cancelled on iOS).
	shareFile func(name string, data []byte) (string, error)
	// prepareShare, set on iOS and Android and nil on desktop, prepares a
	// staging location for a streamed file download before sharing it.
	prepareShare func(name string) (*shareFileTarget, error)
	// downloads tracks active streamed file downloads so they can be
	// cancelled by transfer id, on window close, or on app shutdown
	// (download_file.go).
	downloads fileDownloads
	// setClipboardText puts text on the system clipboard. Tests replace it.
	setClipboardText func(text string) error
	// openAddress opens a web address in the default browser (open_link.go).
	// Tests replace it.
	openAddress func(address string) error
	// revealFile runs a command that shows a file in the system file
	// manager (reveal_file.go). Tests replace it.
	revealFile func(revealCall) error
	// userHomeDir returns the current user's home directory (rig_skill.go).
	// Tests replace it so they never touch the host's real home directory.
	userHomeDir func() (string, error)
	// The local instance (local_instance.go). runCLI runs the Marasi CLI,
	// findCLI finds it, and newPassword generates a control password; tests
	// replace all three. cliConfigDir is the --config-dir every CLI call
	// passes, from MARASI_APP_CLI_CONFIG_DIR; "" uses the CLI's default.
	runCLI      runCLIFunc
	findCLI     func() (string, error)
	newPassword func() string
	// keychain keeps connection passwords on a release build; nil on a
	// development build, which uses a 0600 file instead (keychain.go).
	keychain     *keychain
	cliConfigDir string
	// localProxyListener reads the local instance's proxy listener, "" when
	// none runs; update requests skip a system proxy that is it
	// (update_client.go). Tests replace it.
	localProxyListener func() string
	// locals is each local connection's instance, by connection id
	// (local_instance.go's localFor).
	localsMu sync.Mutex
	locals   map[string]*localInstance
	// cliRuntime holds the Marasi CLI's replaceable functions (cli.go).
	cliRuntime cliRuntime
	// lastProbe holds the most recent probeCLI `service status --json` output
	// so ConnectLocal can consume it once instead of spawning a second
	// immediate `service status --json` subprocess.
	lastProbeMu sync.Mutex
	lastProbe   *cliProbeResult
	// windows is the desktop's connection windows (window_seam.go): Wails'
	// window manager in production, a fake in tests.
	windows windowSeam
	// work is each window's unsaved work, reported by its frontend, which
	// holds it in memory only (window_seam.go).
	work windowsWork
	// windowsAt is each window's connection and page, as it reported them
	// last (window_open.go).
	windowsAt windowsAt
	// interfaceViews is the open extension interfaces (interface_view.go).
	interfaceViews interfaceViews
	// eventsRelay shares upstream GET /events SSE streams across desktop
	// windows (events_relay.go).
	eventsRelay eventsRelay
	// use is the window used last and the windows being closed
	// (window_seam.go).
	use windowsUse
	// armoryCancelReply waits for the frontend's answer to an Armory cancel
	// (armory_guard.go); armoryCancelTimeout bounds it (0 is the default).
	armoryCancelMu      sync.Mutex
	armoryCancelReply   map[uint]chan string
	armoryCancelTimeout time.Duration
	// toolDocsFlushReply waits for the frontend's answer to a tool-documents
	// flush (app_tool_documents.go); toolDocsFlushTimeout bounds it (0 is the default).
	toolDocsFlushMu      sync.Mutex
	toolDocsFlushReply   map[uint]chan struct{}
	toolDocsFlushTimeout time.Duration

	// Updates (update.go). build is the running build, from the build-time
	// buildChannel and version; tests set their own.
	build BuildInfo
	// releaseSource is the base URL of the GitHub releases API releases are
	// read from (defaultReleaseSource); tests point it at a fake server.
	releaseSource string
	// updateClient replaces the client update requests use; nil uses
	// updateHTTPClient's.
	updateClient *http.Client
	// sharedUpdateClient pools connections when updateClient is nil.
	updateClientMu     sync.Mutex
	sharedUpdateClient *http.Client
	// systemProxy finds the system proxy for an update request; nil reads
	// the environment and the OS proxy settings. Tests point it at a proxy.
	systemProxy func(*http.Request) (*url.URL, error)
	// updates is the known update state.
	updates updater
	// updateSchedule runs the automatic checks (update_schedule.go).
	updateSchedule updateScheduler
	// updateTicker replaces the ticker automatic checks follow; nil uses a
	// time.Ticker. Tests tick by hand.
	updateTicker func(interval time.Duration) (<-chan time.Time, func())
	// signingKey is the Marasi signing key updates must be signed with
	// (docs/adr/2026-10-17-updates-are-signed-with-an-embedded-key.md), from the key built into the app; nil when the build has none,
	// and then it cannot install updates.
	signingKey *minisign.PublicKey
	// installer is the platform's part of installing an update
	// (update_platform_<goos>.go); nil where the app cannot replace itself.
	installer platformInstaller
	// installLocation is the file or bundle an install replaces, resolved
	// from the running executable; "" when it could not be found.
	installLocation string
	// relaunch starts the build at installLocation while the app shuts down
	// after "Restart now". Tests record the call.
	relaunch func(location string) error
	// quitApp quits through the normal shutdown, shouldQuit included.
	quitApp func()
	// quitting is set once beforeClose lets Marasi close, so a quit that
	// passes through it twice (closing the window, then quitting the app)
	// asks only once.
	quitting atomic.Bool
	// askingToQuit is set while askThenQuit waits for an answer, so a second
	// ⌘Q or close doesn't open a second prompt.
	askingToQuit atomic.Bool
	// quitQuestion waits for, and keeps, the answer to "Stop Marasi too?"
	// (quit_question.go).
	quitQuestion quitQuestion
	// restarting is set once the researcher confirmed "Restart now", so
	// beforeClose does not ask about losing work a second time and close
	// relaunches.
	restarting atomic.Bool
}

// NewApp creates the App on the app config in this machine's user config
// directory.
func NewApp() *App {
	userConfigDir, err := os.UserConfigDir()
	if err != nil {
		log.Fatal(fmt.Errorf("reading user config dir : %w", err))
	}
	appConfigDir := filepath.Join(userConfigDir, "Marasi")
	config, err := LoadConfig(appConfigDir)
	if err != nil {
		log.Fatal(err)
	}
	app := newApp(appConfigDir)
	app.Config = config
	return app
}

// newApp wires the desktop runtime around configDir, the app config
// directory. Everything about projects and traffic is the service's: the
// frontend reaches it through its service client.
func newApp(configDir string) *App {
	app := &App{
		build:         BuildInfo{Channel: buildChannel, Version: version},
		releaseSource: defaultReleaseSource,
		userHomeDir:   os.UserHomeDir,
	}
	app.useDesktopRuntime()
	app.useLocalInstanceRuntime()
	app.useKeychainRuntime()
	app.signingKey = loadSigningKey()
	app.installer = defaultInstaller()
	app.installLocation = resolveInstallLocation(app.installer)
	app.relaunch = func(location string) error {
		if app.installer == nil {
			return errors.New("Marasi cannot relaunch itself on this platform")
		}
		// The new build waits for this copy to exit before it takes the
		// single instance lock (relaunch_wait.go).
		return app.installer.relaunch(location, relaunchArgsFor(os.Getpid())...)
	}
	app.launchChrome = launchWithMarasi
	// Marasi's config directory is the local instance's: the CLI's override,
	// else the app config directory, which is Marasi's default.
	app.marasiConfigDir = configDir
	if app.cliConfigDir != "" {
		app.marasiConfigDir = app.cliConfigDir
	}
	return app
}

// ServiceStartup is called when Wails starts the app, before the window
// loads. It saves the app's context and starts the update checks (not in
// the mobile apps, which have no updater); the frontend connects to the
// service.
func (a *App) ServiceStartup(ctx context.Context, _ application.ServiceOptions) error {
	a.ctx = ctx
	go a.removeUpdateLeftovers()
	go a.removeCLILeftovers()
	if !mobileApp {
		a.startUpdateChecks(ctx)
	}
	return nil
}

func (a *App) ToggleFlag(name string) (*Config, error) {
	err := a.Config.ToggleFlag(name)
	if err != nil {
		return a.Config, fmt.Errorf("toggling flag : %w", err)
	}
	return a.Config, nil
}

func (a *App) SetFlag(name string, value string) (*Config, error) {
	err := a.Config.SetFlag(name, value)
	if err != nil {
		return a.Config, fmt.Errorf("setting flag : %w", err)
	}
	return a.Config, nil
}

// OpenFileDialog shows a file selection dialog and returns the selected file path
func (a *App) OpenFileDialog() (string, error) {
	return a.openFileDialog(openDialogOptions{
		Title: "Select Project File",
		Filters: []fileFilter{
			{DisplayName: "Project Files (*.marasi)", Pattern: "*.marasi"},
			{DisplayName: "All Files (*.*)", Pattern: "*.*"},
		},
	})
}

// projectFolderEnv, when set, is used as the chosen folder instead of
// showing the native folder picker, which tests and the headless
// verification (verify-marasi) cannot drive.
const projectFolderEnv = "MARASI_PROJECT_FOLDER"

// ChooseProjectFolder shows a folder picker for where a new project goes and
// returns the chosen folder, or "" when cancelled.
func (a *App) ChooseProjectFolder() (string, error) {
	if folder := os.Getenv(projectFolderEnv); folder != "" {
		return folder, nil
	}
	return a.openFileDialog(openDialogOptions{Title: "Choose Project Folder", Folder: true})
}

// ProjectFileExists reports whether path names an existing file or folder on
// this machine, so creating a project in a chosen folder never opens one
// that is already there.
func (a *App) ProjectFileExists(path string) bool {
	_, err := os.Stat(path)
	return err == nil
}

// ConfirmConnectionSwitch asks before leaving the current connection discards
// unsaved work or cancels active Armory runs. If the runs cannot be cancelled
// (for example because the service is unreachable), it tells the researcher
// why and offers to switch anyway.
func (a *App) ConfirmConnectionSwitch(ctx context.Context) (bool, error) {
	confirmed, err := a.confirmLosingWindowWork(callingWindow(ctx), "Switch Connection", 0)
	if err != nil {
		log.Printf("cancelling active Armory runs before switching connection: %v", err)
		return a.confirmArmoryCancelFailed("Switch Anyway", "Switch connection", err), nil
	}
	return confirmed, nil
}

// ConfirmProjectSwitch asks before a project switch loses the window's unsaved
// work, cancels its active Armory runs, or closes open recorded WebSockets
// (askLosingWork), and reports whether the switch goes ahead. The frontend
// opens the project on the service once it does.
func (a *App) ConfirmProjectSwitch(ctx context.Context, openWebSockets int) (bool, error) {
	return a.confirmLosingWindowWork(callingWindow(ctx), "Switch Project", openWebSockets)
}

// ConfirmServiceRestart asks before restarting the connected service loses the
// window's unsaved work, cancels its active Armory runs, or closes open
// recorded WebSockets (askLosingWork), and reports whether the restart goes
// ahead.
func (a *App) ConfirmServiceRestart(ctx context.Context, openWebSockets int) (bool, error) {
	return a.confirmLosingWindowWork(callingWindow(ctx), "Restart Marasi", openWebSockets)
}

// ServiceShutdown is called when Wails shuts the app down, after the quit
// went ahead. When the quit question or When quitting said Stop, it stops
// every owned run (a local instance's run the app started, in this launch
// or an earlier one); after "Restart now" it stops none, and relaunches.
func (a *App) ServiceShutdown() error {
	a.downloads.cancelAll()
	a.eventsRelay.close()
	a.stopUpdateChecks()
	a.CancelUpdateDownload()
	if a.stopsOwnedRunsOnQuit() {
		if err := a.stopOwnedRuns(); err != nil {
			log.Printf("%v", err)
		}
	}
	a.relaunchIfRestarting()
	return nil
}

// shouldQuit is Wails' ShouldQuit: it reports whether a quit may go ahead.
// It runs on the main thread, where waiting for a dialog would hang Linux, so
// when the quit would lose work or ask the quit question and isn't
// confirmed yet it refuses, and asks in the background before quitting
// again.
func (a *App) shouldQuit() bool {
	if a.restarting.Load() || a.quitting.Load() {
		return true
	}
	if !a.hasWorkToLose() && !a.asksOnQuit() {
		a.saveOpenWindows()
		a.quitting.Store(true)
		return true
	}
	if a.askingToQuit.CompareAndSwap(false, true) {
		go a.askThenQuit()
	}
	return false
}

// windowClosing runs when the researcher closes window id. When another
// window stays open it asks only about this window's work, cancels only its
// Armory runs, and lets only it close. Closing the last window quits
// Marasi, so the close is cancelled and Marasi asks and quits instead: one
// shutdown path on every OS. The quit's own closing of the window goes ahead.
func (a *App) windowClosing(id uint, cancel func()) {
	if a.restarting.Load() || a.quitting.Load() {
		return
	}
	others, ok := a.beginClosing(id)
	if !ok {
		// Its close is already asking.
		cancel()
		return
	}
	if !others {
		a.endClosing(id)
		cancel()
		if a.askingToQuit.CompareAndSwap(false, true) {
			a.askThenQuit()
		}
		return
	}
	if a.work.window(id).toolDocsPending {
		a.flushToolDocuments([]uint{id})
	}
	confirmed, err := a.confirmLosingWindowWork(id, "Close Window", 0)
	if err != nil {
		log.Printf("cancelling the window's active Armory runs: %v", err)
		if !a.confirmArmoryCancelFailed("Close Anyway", "Close window", err) {
			a.endClosing(id)
			cancel()
		}
		return
	}
	if !confirmed {
		a.endClosing(id)
		cancel()
	}
}

// askThenQuit quits unless beforeClose keeps Marasi open. The caller has set
// askingToQuit, so only one prompt is open at a time.
func (a *App) askThenQuit() {
	defer a.askingToQuit.Store(false)
	if a.beforeClose() {
		return
	}
	a.quitApp()
}

// beforeClose asks before closing Marasi would lose work, then asks the quit
// question, and reports whether to keep Marasi open.
func (a *App) beforeClose() bool {
	// "Restart now" or an earlier pass has already warned about losing work.
	if a.restarting.Load() || a.quitting.Load() {
		return false
	}
	confirmed, err := a.confirmLosingWork("Close Marasi")
	if err != nil {
		log.Printf("cancelling active Armory runs: %v", err)
		if !a.confirmArmoryCancelFailed("Quit Anyway", "Close Marasi", err) {
			return true
		}
	} else if !confirmed {
		return true
	}
	if a.askAboutOwnedRuns() {
		return true
	}
	a.saveOpenWindows()
	a.quitting.Store(true)
	return false
}

// SetUnsavedDraftCount records how many launchpads have a dirty Launchpad
// draft in the calling window. The frontend calls it whenever that number
// changes, so quitting or switching the project can warn before the drafts
// are lost.
func (a *App) SetUnsavedDraftCount(ctx context.Context, count int) {
	a.work.report(callingWindow(ctx), func(work *windowWork) { work.drafts = count })
}

// SetUnsavedLogbookEdits records whether the calling window's Logbook has
// unsaved edits (an open finding or test case, or an inline fix with
// input). The frontend calls it whenever that changes, so quitting,
// switching the project or following another client's switch can warn
// first.
func (a *App) SetUnsavedLogbookEdits(ctx context.Context, unsaved bool) {
	a.work.report(callingWindow(ctx), func(work *windowWork) { work.logbookEdits = unsaved })
}

// SetUnsavedWorkshopEdits records how many Workshop rigs hold unsaved
// in-memory edits in the calling window. The frontend calls it whenever that
// number changes, so quitting, closing the window or switching the project
// can warn before the edits are lost.
func (a *App) SetUnsavedWorkshopEdits(ctx context.Context, count int) {
	a.work.report(callingWindow(ctx), func(work *windowWork) { work.workshopEdits = count })
}

// SetUnsavedWaypointEdits records whether Settings → Waypoints holds unsaved
// edits in the calling window. The frontend calls it whenever that changes, so
// quitting, closing the window, switching the project or following another
// client's switch can warn before the edits are discarded.
func (a *App) SetUnsavedWaypointEdits(ctx context.Context, unsaved bool) {
	a.work.report(callingWindow(ctx), func(work *windowWork) { work.waypointEdits = unsaved })
}

// confirmLosingWork flushes any windows with pending tool-document saves, then
// asks once before action discards unsaved Launchpad drafts, Logbook edits,
// Workshop edits, Waypoints edits, or tool documents (app_tool_documents.go),
// or cancels active Armory runs, naming whichever applies. It returns true when
// there is nothing to lose, or the user goes ahead and any active Armory runs
// were cancelled.
func (a *App) confirmLosingWork(action string) (bool, error) {
	if pending := a.work.withPendingToolDocs(); len(pending) > 0 {
		a.flushToolDocuments(pending)
	}
	return a.askLosingWork(lossPrompt{action: action, cancel: "Cancel", end: " Continue?"}, a.work.combined(), a.work.withArmoryRuns())
}

// confirmLosingWindowWork is confirmLosingWork for window id's work alone:
// it names only that window's work and cancels only its Armory runs, plus any
// open recorded WebSockets the action would close on the service.
func (a *App) confirmLosingWindowWork(id uint, action string, openWebSockets int) (bool, error) {
	work, runsIn := a.windowWork(id)
	return a.askLosingWork(lossPrompt{action: action, cancel: "Cancel", end: " Continue?", openWebSockets: openWebSockets}, work, runsIn)
}

// windowWork is window id's work and, when it has active Armory runs, the
// window to cancel them in.
func (a *App) windowWork(id uint) (windowWork, []uint) {
	work := a.work.window(id)
	if work.armoryRuns > 0 {
		return work, []uint{id}
	}
	return work, nil
}

// ConfirmFollowProject asks before loading project, which another client
// (the Marasi CLI, another app) opened on the service, loses the window's
// unsaved work or cancels its active Armory runs (askLosingWork). Stay keeps
// the pages on the project they show. It returns true when there is nothing to
// lose or the user chose to load it.
func (a *App) ConfirmFollowProject(ctx context.Context, project string) (bool, error) {
	action := "Load " + project
	work, runsIn := a.windowWork(callingWindow(ctx))
	return a.askLosingWork(lossPrompt{
		lead:   "Another client opened " + project + ".",
		action: action,
		cancel: "Stay",
	}, work, runsIn)
}

// lossPrompt is what askLosingWork asks: lead opens the message, action is
// the title and the button that goes ahead, cancel the one that doesn't, end
// closes the message, and openWebSockets is the count of open recorded
// WebSockets the action will close (0 when none or already closed).
type lossPrompt struct {
	lead, action, cancel, end string
	openWebSockets            int
}

// askLosingWork asks prompt about work, and once the researcher goes ahead
// cancels the Armory runs in the windows runsIn names.
func (a *App) askLosingWork(prompt lossPrompt, work windowWork, runsIn []uint) (bool, error) {
	var losses []string
	if prompt.lead != "" {
		losses = append(losses, prompt.lead)
	}
	lead := len(losses)
	if drafts := draftsMessage(work.drafts); drafts != "" {
		losses = append(losses, drafts+" "+prompt.action+" will discard them.")
	}
	if work.logbookEdits {
		losses = append(losses, "The Logbook has unsaved edits. "+prompt.action+" will discard them.")
	}
	if workshop := workshopEditsMessage(work.workshopEdits); workshop != "" {
		losses = append(losses, workshop+" "+prompt.action+" will discard them.")
	}
	if work.waypointEdits {
		losses = append(losses, "Waypoints has unsaved edits. "+prompt.action+" will discard them.")
	}
	if docs := toolDocumentsMessage(work.toolDocs, work.toolDocsMemory, work.toolDocsPending, prompt.action); docs != "" {
		losses = append(losses, docs)
	}
	hasRuns := work.armoryRuns > 0
	if hasRuns {
		losses = append(losses, prompt.action+" will cancel all active Armory runs.")
	}
	if ws := openWebSocketsMessage(prompt.openWebSockets, prompt.action); ws != "" {
		losses = append(losses, ws)
	}
	if len(losses) == lead {
		return true, nil
	}
	if !a.confirmWith(prompt.action, strings.Join(losses, " ")+prompt.end, prompt.cancel) {
		return false, nil
	}
	if !hasRuns {
		return true, nil
	}
	return a.cancelArmoryRuns(runsIn)
}

// confirmArmoryCancelFailed tells the researcher why active Armory runs
// could not be cancelled and asks whether to go ahead anyway.
func (a *App) confirmArmoryCancelFailed(forceAction, action string, err error) bool {
	message := fmt.Sprintf("Couldn't cancel active Armory runs: %v. %s anyway?", err, action)
	return a.confirmWith(forceAction, message, "Cancel")
}

// hasWorkToLose reports whether closing Marasi now would discard unsaved
// Launchpad drafts, Logbook edits, Workshop edits, Waypoints edits or tool
// documents, or cancel active Armory runs.
func (a *App) hasWorkToLose() bool {
	return a.work.combined().losesAnything()
}

// draftsMessage describes count unsaved Launchpad drafts, or is empty.
func draftsMessage(count int) string {
	switch {
	case count <= 0:
		return ""
	case count == 1:
		return "1 launchpad has an unsaved draft."
	default:
		return fmt.Sprintf("%d launchpads have unsaved drafts.", count)
	}
}

// workshopEditsMessage describes count rigs with unsaved Workshop edits, or is empty.
func workshopEditsMessage(count int) string {
	switch {
	case count <= 0:
		return ""
	case count == 1:
		return "1 rig has unsaved Workshop edits."
	default:
		return fmt.Sprintf("%d rigs have unsaved Workshop edits.", count)
	}
}

// openWebSocketsMessage describes count open recorded WebSockets that action
// will close, or is empty when count is not positive.
func openWebSocketsMessage(count int, action string) string {
	switch {
	case count <= 0:
		return ""
	case count == 1:
		return action + " will close 1 open WebSocket."
	default:
		return fmt.Sprintf("%s will close %d open WebSockets.", action, count)
	}
}

// confirm shows a warning dialog with Cancel and action buttons and reports
// whether the user pressed action.
func (a *App) confirm(action, message string) bool {
	return a.confirmWith(action, message, "Cancel")
}

// confirmWith is confirm with cancel naming the button that doesn't go ahead.
func (a *App) confirmWith(action, message, cancel string) bool {
	result, err := a.messageDialog(messageDialogOptions{
		Type:          warningDialog,
		Title:         action,
		Message:       message,
		Buttons:       []string{cancel, action},
		DefaultButton: cancel,
		CancelButton:  cancel,
	})
	if err != nil {
		log.Printf("confirming %s: %v", action, err)
		return false
	}
	return result == action
}

func (a *App) GetMarasiConfig() *Config {
	return a.Config
}

// CopyCertToClipboard puts the proxy certificate's PEM, which the frontend
// read from the service's GET /certificate, on the clipboard.
func (a *App) CopyCertToClipboard(certPEM string) error {
	if certPEM == "" {
		return fmt.Errorf("certificate is not available")
	}
	return a.setClipboardText(certPEM)
}
