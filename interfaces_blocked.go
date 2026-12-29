package main

// InterfacesBlocked is why no extension interface may run in this app's web
// view, in few words, or "" when they may. An interface has no network only
// while the web view opens no connection by itself, which no frame's policy
// stops. Each desktop turns that off its own way, and says here when it
// couldn't. iOS and Android close the whole web view instead
// (LimitWebViewNetwork), and say it there.
func (a *App) InterfacesBlocked() string {
	return interfacesBlocked()
}

// cantStayOffline is the reason for a switch that is missing or didn't take.
const cantStayOffline = "The web view can't be kept offline"
