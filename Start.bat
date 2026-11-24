@echo off
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js was not found. Install Node.js 24.15 or newer, then run Start.bat again.
  if not defined FOLIO_MANAGER pause
  exit /b 1
)

for /f "tokens=1,2 delims=." %%A in ('node -p "process.versions.node"') do (
  if %%A LSS 24 goto unsupported_node
  if %%A EQU 24 if %%B LSS 15 goto unsupported_node
)

if not exist ".env" (
  copy ".env.example" ".env" >nul
  echo Created .env. Check the database settings before continuing.
)

if exist "node_modules\.bin\vite.cmd" if exist "node_modules\typescript\package.json" if exist "node_modules\@tailwindcss\vite\package.json" if exist "node_modules\react\package.json" if exist "node_modules\react-dom\package.json" goto packages_ready
echo Installing the app's Node.js packages. Internet access is needed once.
call npm install --include=dev
if errorlevel 1 goto setup_failed
:packages_ready

if defined FOLIO_MANAGER (
  if exist "static\js\app.js" if exist "static\js\gallery-controls.js" if exist "static\js\gallery-density-state.js" if exist "static\js\grayscale-preview.js" if exist "static\js\inspector-geometry.js" if exist "static\js\sidebar-state.js" if exist "static\ui\app.js" if exist "static\ui\app.css" goto ui_ready
)
echo Building the Folio interface...
call npm run build
if errorlevel 1 goto ui_build_failed
:ui_ready

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0Start-MariaDB.ps1"
if errorlevel 1 goto database_failed

:run_server
set "FOLIO_SUPERVISED=1"
node server.ts
if %errorlevel%==75 goto run_server
if errorlevel 1 (
  echo Local Design Library stopped. Check the database settings and server log above.
  if not defined FOLIO_MANAGER pause
  exit /b 1
)
exit /b 0

:ui_build_failed
echo Folio could not build its interface. Check that the Node packages installed correctly.
if not defined FOLIO_MANAGER pause
exit /b 1

:database_failed
echo Local MariaDB could not start. Check its installation and the data\mariadb.log file.
if not defined FOLIO_MANAGER pause
exit /b 1

:unsupported_node
echo Node.js 24.15 or newer is required to run the TypeScript server. Update Node.js, then run Start.bat again.
if not defined FOLIO_MANAGER pause
exit /b 1

:setup_failed
echo Local Design Library could not finish its first-time setup.
if not defined FOLIO_MANAGER pause
exit /b 1
