# -*- mode: python ; coding: utf-8 -*-

import os
from pathlib import Path

block_cipher = None
spec_dir = Path(SPECPATH)
project_root = spec_dir.parent

a = Analysis(
    [str(project_root / 'main.py')],
    pathex=[str(project_root)],
    binaries=[],
    datas=[
        (str(project_root / 'app' / 'localization'), 'app/localization'),
        (str(project_root / 'app' / 'assets'), 'app/assets'),
        (str(project_root / 'database'), 'database'),
        (str(project_root / 'install.sql'), '.'),
    ],
    hiddenimports=[
        'PySide6.QtCore',
        'PySide6.QtGui',
        'PySide6.QtWidgets',
        'PySide6.QtPrintSupport',
        'PySide6.QtNetwork',
        'sqlalchemy.ext.baked',
        'sqlalchemy.dialects.postgresql',
        'sqlalchemy.dialects.postgresql.psycopg',
        'sqlalchemy.dialects.sqlite',
        'psycopg',
        'psycopg_binary',
        'psycopg.pq',
        'psycopg.rows',
        'psycopg.types',
        'openpyxl',
        'openpyxl.styles',
        'argon2',
        'argon2.low_level',
        '_cffi_backend',
        'sqlite3',
        'dotenv',
    ],
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=['tkinter', 'unittest'],
    win_no_prefer_redirects=False,
    win_private_assemblies=False,
    cipher=block_cipher,
    noarchive=False,
)

pyz = PYZ(a.pure, a.zipped_data, cipher=block_cipher)

exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name='WaterBusinessManager',
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=False,
    console=False,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
    icon=str(project_root / 'app' / 'assets' / 'icon.ico'),
)

coll = COLLECT(
    exe,
    a.binaries,
    a.zipfiles,
    a.datas,
    strip=False,
    upx=False,
    upx_exclude=[],
    name='WaterBusinessManager',
)
