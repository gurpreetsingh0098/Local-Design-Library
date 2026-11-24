# Folio Manager (native Windows)

Folio Manager is a small, native Win32 system-tray companion for the local Node.js website. It is written in C++ and uses Windows APIs for the tray icon, process control, settings, notifications, HTTP requests, and Git command execution. It does not ship the .NET runtime, Electron, a browser engine, or another application runtime.

## What it does

- Starts the existing website through the repository's \`Start.bat\`.
- Opens the local website in the default browser.
- Stops and restarts the website through its private loopback control endpoint.
- Leaves MariaDB running when the website is stopped or the manager exits.
- Updates only a clean local \`main\` checkout whose \`origin\` points to \`gurpreetsingh0098/Local-Design-Library\`.
- Uses the machine's existing Git credential manager; no GitHub token is embedded in the executable.
- Always reinstalls exact dependencies from the lockfile with `npm ci --include=dev` before update validation, then runs `npm run check:update` (strict type checks and regression tests only). The committed browser/UI bundles are generated and verified by Windows CI; the end-user updater does not rebuild them.
- Rolls back the checkout if update validation fails or the updated website cannot start.
- Runs the exact update-validation command in Windows CI before changes are considered verified. On a local failure, the tray message shows the exit code; use the tray menu's **View Logs** action for the full npm/type-check/test output at `%LOCALAPPDATA%\\Programs\\Folio Manager\\logs\\manager.log`.
- Keeps settings and logs under the per-user installation directory.

## Installation and requirements

Download the \`FolioManager-native-win-x64\` artifact from the successful **Folio Manager Build** GitHub Actions run and extract \`FolioManager.exe\). On first launch it copies itself to:

\`%LOCALAPPDATA%\Programs\Folio Manager\FolioManager.exe\`

The same directory contains \`settings.json\` and \`logs\manager.log\`. Existing settings are migrated from the earlier \`%LOCALAPPDATA%\FolioManager\settings.json\` location.

The computer still needs the website's normal dependencies: Node.js 24.15+, a working local MariaDB installation, and a local Git checkout. Git for Windows and its configured credential helper are used for updates. The manager itself does not bundle any of those dependencies.

At first launch, choose the folder containing \`Start.bat\`, \`server.ts\`, \`package.json\`, and \`.git\`.

## Stop behavior

The manager first requests graceful shutdown from the website's private local endpoint. If the website does not stop within the timeout, it may terminate only the verified \`node.exe\` process reported by that endpoint. It does not use a recursive process-tree kill. MariaDB is started independently by \`Start-MariaDB.ps1\` and is intentionally left running.

## Local security

The website's manager routes are enabled only in local Windows mode when \`FOLIO_MANAGER=1\` and a random 256-bit per-installation token is supplied. Requests must originate from loopback and carry that token. These routes are disabled in production. The token is stored in the local settings file and is never sent to GitHub.

## Build

The GitHub Actions workflow builds a Windows x64 GUI executable with MSVC, the static Visual C++ runtime, and Windows system libraries. It validates that the resulting executable contains the Folio application icon and publishes the single \`FolioManager.exe\` artifact.
