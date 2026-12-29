<div align="center">

# Marasi App

[![GoDoc](https://godoc.org/github.com/tfkr-ae/marasi-app?status.png)](https://godoc.org/github.com/tfkr-ae/marasi-app)

<img src="images/logo.svg" width="150" alt="Marasi">

A desktop GUI application for web application security testing built on top of the [Marasi library](https://github.com/tfkr-ae/marasi).

[marasi.app](https://marasi.app)
[telegram](https://t.me/marasiproxy)
</div>

Marasi (مراسي) is Arabic for dockyards — places where ships are received, maintained, and dispatched. Like a dockyard for HTTP traffic, Marasi lets you intercept, inspect, modify, and extend requests as they flow through your applications.

## Features

- **Desktop GUI Interface**: Cross-platform desktop application built with Wails
- **HTTP/HTTPS Proxy**: TLS-capable proxy server with certificate management
- **Request/Response Interception**: Modify traffic in real-time with an intuitive interface
- **Lua Rules**: Script what Checkpoint intercepts
- **Project Management**: SQLite-based storage for all proxy data (requests, responses, metadata)
- **Launchpad**: Replay and modify HTTP requests
- **Scope Management**: Filter traffic with inclusion/exclusion rules
- **Waypoints**: Override hostnames for request routing
- **Chrome Integration**: Auto-configure Chrome with proxy settings

## Core Components

### Desktop Application
- Built with [Wails v3](https://v3.wails.io) for cross-platform desktop functionality
- Svelte frontend with modern UI components
- Real-time event communication between frontend and backend
- Project file management with .marasi format

### Checkpoint
Lua rules that decide which requests, responses and messages are intercepted

### Application File Format
SQLite-based application file format stores:
- Complete request/response data with timing
- Rig management and settings
- Launchpad entries for request replay
- Comprehensive logging system
- User notes and hostname waypoints

## Installation

### Building from Source

Requirements:
- Go
- Node.js
- On Linux, GTK 4 and WebKitGTK 6.0 (`libgtk-4-dev libwebkitgtk-6.0-dev` on Debian and Ubuntu)

```bash
# Clone the repository
git clone https://github.com/tfkr-ae/marasi-app
cd marasi-app

# Install the frontend dependencies, the wails3 CLI and the bindings
scripts/bootstrap.sh

# Build the application into bin/ (on macOS, `wails3 package` builds bin/marasi-app.app)
wails3 build
```

## Development

```bash
# Run in development mode
wails3 dev
```

## Usage

1. Launch the Marasi app
2. Continue with the scratchpad project / create a new project
3. Begin intercepting and analyzing web traffic

## Rigs

A rig can bring a page of its own to Marasi App. The [`skills/marasi-rig-ui/`](skills/marasi-rig-ui/SKILL.md) agent skill holds the [interface guide](skills/marasi-rig-ui/references/guide.md), [styles reference](skills/marasi-rig-ui/references/styles.md), [SDK types](skills/marasi-rig-ui/references/marasi.d.ts), and the [Vite + Svelte starter](skills/marasi-rig-ui/references/starter) to copy.

# GitHub Discussion
Use the [GitHub Discussion](https://github.com/tfkr-ae/marasi-app/discussions) to provide feedback, ask questions or discuss the project.