package main

import "fmt"

// Codes the frontend reads from a refused call. Wails passes on only the
// error text, so an error the frontend acts on carries one of these
// (codedError), and frontend/src/lib/errorCodes.js's codeIDs reads it.
const (
	// codeCLIMissing: there is no Marasi CLI at the custom path or on PATH,
	// so the frontend offers to install one.
	codeCLIMissing = "cli_missing"
	// codeInstanceOutdated: the running local instance is an older Marasi
	// than the app needs (it lacks a control route, such as pairing), so
	// the frontend offers to restart it with the app's CLI
	// (RestartLocalInstance). The cause names its version.
	codeInstanceOutdated = "instance_outdated"
	// codeInstanceStartFailed: the local instance wasn't running and the CLI
	// couldn't start it, so nothing runs there; the frontend offers the
	// carried CLI when the installed one is another version.
	codeInstanceStartFailed = "instance_start_failed"
	// codeChromeLaunchFailed: the Chrome launcher couldn't start Chrome,
	// such as when no Chrome executable is found; the frontend shows why.
	codeChromeLaunchFailed = "chrome_launch_failed"
	// codeChromeProfileInUse: the Chrome profile is running for another
	// connection (chrome.go); the cause names the profile and that
	// connection, and the frontend shows it.
	codeChromeProfileInUse = "chrome_profile_in_use"
	// codeChromeProfileInvalid: the Chrome profile's name isn't a directory
	// of its own, such as "." (chrome_config.go).
	codeChromeProfileInvalid = "chrome_profile_invalid"
	// codeDownloadCancelled: an in-flight streamed download was cancelled by
	// the user, a connection switch, or closing the window/app (download_file.go).
	codeDownloadCancelled = "download_cancelled"
	// codeSaveDialogUnavailable: the build has no native save dialog (such as
	// -tags server without a stub path), so the frontend explains the fallback.
	codeSaveDialogUnavailable = "save_dialog_unavailable"
	// codeDownloadUnreachable: the streamed download could not reach the URL.
	codeDownloadUnreachable = "download_unreachable"
	// codeDownloadInterrupted: the connection dropped, timed out, or ended
	// before Content-Length bytes arrived; any temp file was removed.
	codeDownloadInterrupted = "download_interrupted"
	// codeDownloadWriteFailed: creating, writing, closing, or renaming the
	// file on disk failed; any temp file was removed.
	codeDownloadWriteFailed = "download_write_failed"
	// codeDownloadUnauthorized: the endpoint rejected authentication (HTTP 401).
	codeDownloadUnauthorized = "download_unauthorized"
	// codeDownloadNotFound: the endpoint answered HTTP 404.
	codeDownloadNotFound = "download_not_found"
	// codeDownloadHTTPFailed: the endpoint answered a non-2xx HTTP status
	// without a recognized error code.
	codeDownloadHTTPFailed = "download_http_failed"
	// codeSkillAlreadyExists: the target marasi-rig-ui skill directory already
	// exists and overwrite was not confirmed (rig_skill.go).
	codeSkillAlreadyExists = "skill_already_exists"
	// codeSkillPathInvalid: the chosen skills parent directory is empty,
	// relative, root, invalid, or points at a symlink/non-directory (rig_skill.go).
	codeSkillPathInvalid = "skill_path_invalid"
	// codeSkillInstallUnsupported: direct disk installation or folder browsing
	// is not available in this build (mobile or -tags server) (rig_skill.go).
	codeSkillInstallUnsupported = "skill_install_unsupported"
)

// codedError wraps err with what and code: "<what>: <code>: <err>". The
// frontend's codeIDs and codeCause read it.
func codedError(what, code string, err error) error {
	return fmt.Errorf("%s: %s: %w", what, code, err)
}
