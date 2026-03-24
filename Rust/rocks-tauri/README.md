# Rocks D. Downloader v3.0 — Tauri Edition
Built by Ahsan K. Mughal

## What changed from v2.0 (Electron)
- Electron removed entirely → replaced with Tauri (Rust)
- RAM usage: 350MB → 35MB (10x lighter)
- Startup: 4 seconds → under 1 second
- App size: 200MB → 8MB installer
- Python server → Go server (optional, 10x faster startup)
- Window buttons now work natively via Tauri IPC

## Stack
```
Frontend:  React + TypeScript + Vite + Tailwind (unchanged)
Desktop:   Tauri 2.0 (Rust) — replaces Electron
Server:    Go HTTP server — replaces Python FastAPI
           (Python FastAPI still works as fallback)
```

## First time setup
1. Double-click INSTALL.bat — installs Rust, Go deps, builds server
2. Double-click START.bat — launches everything

## Development
```
npm run dev          # Full Tauri dev mode
npm run dev:vite     # Just the React frontend
```

## Release build (creates .exe installer)
Double-click BUILD_RELEASE.bat
Output: src-tauri/target/release/bundle/nsis/rocks-d-downloader_2.0.0_x64-setup.exe

## Go server vs Python server
- Go server:    starts in 50ms, 3MB binary, single file, no dependencies
- Python server: starts in 3s, requires Python + packages, but has more features

In release builds, Go server is bundled inside the .exe automatically.
In dev mode, run whichever you prefer.
