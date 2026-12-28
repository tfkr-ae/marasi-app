package main

import (
	"embed"
	"io/fs"
	"log/slog"
	"os"
	"runtime"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// The frontend build, its compressible files stored only as <name>.gz
// (frontend/gzipBuild.js); newAssetHandler serves them.
//
//go:embed all:frontend/build
var assets embed.FS

func main() {
	// After an update, wait for the old copy to let go of the single
	// instance lock (relaunch_wait.go).
	waitForPreviousCopy(os.Args[1:], previousCopyTimeout)

	app := NewApp()

	build, err := fs.Sub(assets, "frontend/build")
	if err != nil {
		panic(err)
	}

	opts := application.Options{
		Name: "Marasi",
		Assets: application.AssetOptions{
			Handler:    newAssetHandler(build, serverBuild),
			Middleware: runtimeGuard(runtime.GOOS),
		},
		Services: []application.Service{
			application.NewService(app),
		},
		ShouldQuit:     app.shouldQuit,
		SingleInstance: app.singleInstance(),
		ErrorHandler:   handleWailsError,
		LogLevel:       slog.LevelError,
	}
	modifyOptionsForIOS(&opts)
	turnOffFrameWebRTC(&opts)
	turnOffFramePreconnect()
	wails := application.New(opts)
	app.wails = wails
	quitOnSignal(app)
	if menu := applicationMenu(app.newWindowFromMenu); menu != nil {
		wails.Menu.SetApplicationMenu(menu)
	}

	// The windows open at the last quit or restart, else one on
	// active_connection (window_restore.go).
	app.openStartWindows()

	if err := wails.Run(); err != nil {
		println("Error:", err.Error())
	}
}
