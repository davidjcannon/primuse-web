@echo off
setlocal
title Configure Primuse Web
pushd "%~dp0" || goto :error
where node.exe >nul 2>&1 || goto :node
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 24 ? 0 : 1)" || goto :node
node src/server/desktop.ts --configure
if errorlevel 1 goto :error
echo Close any running Primuse Web instance and launch it again to use the new address.
popd
pause
exit /b 0
:node
echo Install Node.js 24 or later from https://nodejs.org/ and reopen this launcher.
:error
popd
pause
exit /b 1
