# -*- coding: utf-8 -*-
"""Application settings accessors.

This module is the single authoritative entry point for reading and writing
persistent settings.  Import from here — not from utils.helpers directly —
so that the rest of the codebase has one clear seam for settings I/O.

Previously this file was a hollow 4-line wildcard re-export of helpers.py,
which provided no isolation and polluted every importer's namespace with the
entire helpers module.
"""

from utils.helpers import (
    DEFAULTS,
    load_settings,
    save_settings,
    _sanitise_cfg,
    _migrate_cfg,
    SETTINGS_PATH,
    CONFIG_VERSION,
    APP_VERSION,
)

__all__ = [
    "DEFAULTS",
    "load_settings",
    "save_settings",
    "_sanitise_cfg",
    "_migrate_cfg",
    "SETTINGS_PATH",
    "CONFIG_VERSION",
    "APP_VERSION",
]
