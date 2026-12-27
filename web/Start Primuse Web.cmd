@echo off
setlocal
title Primuse Web
pushd "%~dp0" || goto :error
where node.exe >nul 2>&1 || goto :node
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 24 ? 0 : 1)" || goto :node
where npm.cmd >nul 2>&1 || goto :node
if not exist "node_modules\.bin\vite.cmd" (
  echo Installing dependencies for the first launch. This requires internet access.
  call npm.cmd ci --no-audit --no-fund || goto :error
)
echo Building Primuse Web...
call npm.cmd run build || goto :error
node src/server/desktop.ts
if errorlevel 1 goto :error
popd
exit /b 0
:node
echo Install Node.js 24 or later from https://nodejs.org/ and reopen this launcher.
goto :error
:error
echo.
echo Primuse Web could not start. Review the message above.
popd
pause
exit /b 1
