import os
import sys
import subprocess
import customtkinter as ctk

from ui.app import App, install_global_error_handlers
from utils.helpers import _apply_runtime_palette


def _ensure_embedded_runtime() -> None:
    """Relaunch via the embedded venv if we're not already running inside it."""
    base = os.path.abspath(os.path.dirname(__file__))
    venv_py = os.path.join(base, ".venv312", "Scripts", "pythonw.exe")
    if not os.path.isfile(venv_py):
        return
    cur = os.path.abspath(sys.executable)
    if os.path.normcase(cur) == os.path.normcase(venv_py):
        return
    try:
        subprocess.Popen([venv_py, os.path.abspath(__file__), *sys.argv[1:]])
        raise SystemExit(0)
    except SystemExit:
        raise
    except Exception as e:
        # Relaunch failed — warn the user so they know they may be running with
        # wrong dependencies, then continue with whatever Python is available.
        print(
            f"[WARNING] Could not relaunch via embedded venv ({venv_py}): {e}\n"
            "Continuing with the current interpreter — some features may not work correctly.",
            file=sys.stderr,
        )


def main() -> None:
    _ensure_embedded_runtime()
    install_global_error_handlers()
    ctk.set_appearance_mode("light")
    _apply_runtime_palette("light")
    ctk.set_default_color_theme("blue")
    app = App()
    app.mainloop()


if __name__ == "__main__":
    main()
