@echo off
setlocal
title Primuse Web Metadata Support
where py.exe >nul 2>&1 || goto :python
py -3 -c "import sys;sys.exit(0 if sys.version_info >= (3,11) else 1)" || goto :python
echo Installing the pinned Mutagen metadata library for your Windows user.
py -3 -m pip install --user mutagen==1.47.0
if errorlevel 1 goto :error
py -3 -c "import mutagen.mp4;print('Metadata preview support is ready.')"
if errorlevel 1 goto :error
pause
exit /b 0
:python
echo Install Python 3.11 or later from https://www.python.org/downloads/windows/ with the Python launcher enabled, then run this file again.
:error
pause
exit /b 1
