package main

// platformShareFile replaces the save dialog where there is none: iOS and
// Android set it to the platform share sheet (share_file_ios.go,
// share_file_android.go). On desktop it is nil, and a Save As shows the save
// dialog.
var platformShareFile func(name string, data []byte) (string, error)

// shareFileTarget describes where a streamed download writes its file on a
// mobile platform before presenting the system share sheet.
type shareFileTarget struct {
	// dir is the directory where download_file.go creates its temporary file
	// before atomically renaming it to finalPath.
	dir string
	// finalPath is the named file path handed to the platform share sheet.
	finalPath string
	// share presents the native share sheet for finalPath and returns the
	// shared base filename, or "" when cancelled. On iOS it cleans up dir
	// once the sheet finishes.
	share func() (string, error)
	// cleanup removes staging artifacts if streaming fails or is cancelled
	// before share is invoked.
	cleanup func()
}

// platformPrepareShare replaces the save dialog for streamed downloads on
// platforms that use a share sheet instead of a file picker (iOS, Android).
// On desktop it is nil.
var platformPrepareShare func(name string) (*shareFileTarget, error)
