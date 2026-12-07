@echo off
REM ============================================================
REM  Netlyfly - setup / build helper
REM  Current as of 2026-11-26 (package.json version 1.0.1)
REM
REM  Finds Node.js automatically (PATH or the portable build-tools
REM  folder), enables pnpm via corepack if needed, installs deps,
REM  runs the typecheck and builds the Windows installer.
REM ============================================================

chcp 65001 >nul
cd /d "%~dp0"

set "PORTABLE_NODE=%LOCALAPPDATA%\nexus-build-tools\node-v22.14.0-win-x64"
set "NODE_OK=0"

where node >nul 2>nul
if not errorlevel 1 (
    set "NODE_OK=1"
    goto node_ready
)

if exist "%PORTABLE_NODE%\node.exe" (
    set "PATH=%PORTABLE_NODE%;%PATH%"
    set "NODE_OK=1"
    echo [INFO] Using portable Node.js: %PORTABLE_NODE%
    goto node_ready
)

echo [ERROR] Node.js not found.
echo         Install Node.js 20+ or put a portable build in:
echo         %PORTABLE_NODE%
pause
exit /b 1

:node_ready
node -v
if errorlevel 1 (
    echo [ERROR] node.exe failed to run.
    pause
    exit /b 1
)

REM Make sure pnpm is available.
where pnpm.cmd >nul 2>nul
if errorlevel 1 (
    echo [INFO] pnpm not found, enabling via corepack...
    call corepack enable
    call corepack prepare pnpm@latest --activate
)

if not exist "node_modules\" (
    echo [INFO] Installing dependencies ^(one-time^)...
    call pnpm.cmd install
    if errorlevel 1 goto fail
)

echo.
echo === Typecheck ===
call pnpm.cmd typecheck
if errorlevel 1 goto fail

echo.
echo === Building Windows installer ===
call pnpm.cmd build:win
if errorlevel 1 goto fail

REM Publish the fresh installer at the project root with a clear name.
for /f "delims=" %%v in ('node -p "require('./package.json').version.split('.').slice(0,2).join('.')"') do set "APP_SHORT=%%v"
if exist "dist\Netlyfly_x64.exe" (
    copy /y "dist\Netlyfly_x64.exe" "Netlyfly-%APP_SHORT%-setup.exe" >nul
    echo [INFO] Installer copied to Netlyfly-%APP_SHORT%-setup.exe
)

echo.
echo ============================================================
echo  BUILD OK
echo  Installer: Netlyfly-%APP_SHORT%-setup.exe
echo  Portable:  dist\Netlyfly_x64-portable.7z
echo ============================================================
pause
exit /b 0

:fail
echo.
echo ============================================================
echo  BUILD FAILED - see the log above
echo ============================================================
pause
exit /b 1
