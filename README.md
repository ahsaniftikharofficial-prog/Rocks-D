# Rocks D. Downloader v2.0
**Built by Ahsan K. Mughal**

## First time setup
1. Double-click `INSTALL.bat` — installs all Python and Node packages
2. Double-click `START.bat` — launches the app

## Project structure
```
rocks-d-downloader/
├── backend/           Python engine (your original logic)
│   ├── core/          Job manager, download worker, process monitor
│   ├── utils/         Helpers, parsing, logging
│   ├── server/        FastAPI bridge (main.py + engine.py)
│   └── config/        Settings
├── electron/          Electron main process
├── src/renderer/      React UI
│   ├── components/ui/ Button, Card, Toast, Modal, etc.
│   ├── lib/api.ts     API client
│   └── pages/         Download, Movies, History, Settings
├── START.bat          Launch everything
└── INSTALL.bat        First-time setup
```

## Manual start (if START.bat doesn't work)
Terminal 1: `cd backend && python server/main.py`
Terminal 2 (new window): `npm run dev`
