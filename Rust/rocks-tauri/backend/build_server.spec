# PyInstaller spec for bundling the Python FastAPI server
# Run: pyinstaller build_server.spec

import sys
from PyInstaller.building.build_main import Analysis, PYZ, EXE, COLLECT

block_cipher = None

a = Analysis(
    ['server/main.py'],
    pathex=['.'],
    binaries=[],
    datas=[
        ('config', 'config'),
        ('utils',  'utils'),
        ('core',   'core'),
        ('server', 'server'),
    ],
    hiddenimports=[
        'uvicorn', 'uvicorn.logging', 'uvicorn.loops', 'uvicorn.loops.auto',
        'uvicorn.protocols', 'uvicorn.protocols.http', 'uvicorn.protocols.http.auto',
        'uvicorn.protocols.websockets', 'uvicorn.protocols.websockets.auto',
        'uvicorn.lifespan', 'uvicorn.lifespan.on',
        'fastapi', 'fastapi.routing', 'fastapi.middleware.cors',
        'starlette', 'starlette.routing', 'starlette.middleware',
        'anyio', 'anyio._backends._asyncio',
        'httpx', 'psutil', 'websockets',
    ],
    excludes=['tkinter', 'customtkinter', 'PIL', 'matplotlib'],
    cipher=block_cipher,
    noarchive=False,
)

pyz = PYZ(a.pure, a.zipped_data, cipher=block_cipher)

exe = EXE(
    pyz, a.scripts, a.binaries, a.zipfiles, a.datas,
    name='server',
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=True,
    console=False,          # No console window
    icon='../src-tauri/icons/icon.ico',
    version_file=None,
)
