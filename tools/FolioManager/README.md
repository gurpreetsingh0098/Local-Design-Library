# Folio Manager (native Windows)

Folio Manager is a small, native Win32 system-tray companion for the local Node.js website. It is written in C++ and uses Windows APIs for the tray icon, process control, settings, notifications, HTTP requests, and Git command execution. It does not ship the .NET runtime, Electron, a browser engine, or another application runtime.

## What it does

- Supports two saved runtime modes: the existing Windows Start.bat launcher and Docker Compose. New installations default to Docker mode when both compose.yaml and a local, untracked docker.env are present.
- Opens the local website in the default browser and reports the Docker app container's health when Docker mode is selected.
- Starts, restarts, and stops only the Docker app service. MariaDB and both named volumes remain running and preserved when the app is stopped or the manager exits.
- Retrieves the latest 200 app/database log lines into the manager log and offers Create database backup through the Compose maintenance profile.
- Updates only a clean local main checkout whose origin points to gurpreetsingh0098/Local-Design-Library.
- Uses the machine's existing Git credential manager; no GitHub token is embedded in the executable.
- In Windows mode, reinstalls exact dependencies with npm ci --include=dev and runs npm run check:update. In Docker mode, rebuilds the app image with docker compose build --pull app and waits for the app health check.
- Rolls back the checkout and restores the previous runtime when update validation or startup fails.
- Runs the native manager build and focused Compose-status regression tests in Windows CI. Use View Logs for command output at %LOCALAPPDATA%\Programs\Folio Manager\logs\manager.log.
- Keeps settings and logs under the per-user installation directory.

## Installation and requirements

Download the FolioManager-native-win-x64 artifact from the successful Folio Manager Build GitHub Actions run and extract FolioManager.exe. On first launch it copies itself to:

%LOCALAPPDATA%\Programs\Folio Manager\FolioManager.exe

The same directory contains settings.json and logs\manager.log. Existing settings are migrated from the earlier %LOCALAPPDATA%\FolioManager\settings.json location.

The computer needs a local Git checkout and Git for Windows with its configured credential helper for updates. Windows Start.bat mode also requires Node.js 24.15+ and a local MariaDB instance. Docker Compose mode requires Docker Desktop with the Compose plugin; it does not require host-installed Node.js or MariaDB. The manager itself does not bundle these dependencies.

At first launch, choose the folder containing Start.bat, server.ts, package.json, and .git. If compose.yaml and docker.env are both present, new installations select Docker Compose mode automatically. Change the saved mode from the tray menu with Manage Docker Compose.

## Stop behavior

In Windows mode, the manager requests graceful shutdown through the private local endpoint and may terminate only the verified node.exe process reported by that endpoint. In Docker mode it runs docker compose stop app and never stops MariaDB or removes either named volume. It never uses a recursive process-tree kill or docker compose down -v.

## Local security

The website's manager routes are enabled only in local Windows Start.bat mode when FOLIO_MANAGER=1 and a random 256-bit per-installation token is supplied. Requests must originate from loopback and carry that token. These routes are disabled in production and are not used for Docker Compose control. The token is stored in the local settings file and is never sent to GitHub.

## Build

The GitHub Actions workflow builds a Windows x64 GUI executable with MSVC, the static Visual C++ runtime, and Windows system libraries. It validates that the resulting executable contains the Folio application icon and publishes the single \`FolioManager.exe\` artifact.
