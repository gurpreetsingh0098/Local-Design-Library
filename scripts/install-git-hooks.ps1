# Installs Folio's repository-local Git hooks for this clone only.
$ErrorActionPreference = "Stop"

$repoRoot = & git rev-parse --show-toplevel 2>$null
if ($LASTEXITCODE -ne 0 -or -not $repoRoot) {
    throw "Run this installer from inside a Local Design Library Git checkout."
}

$repoRoot = $repoRoot.Trim()
Set-Location -LiteralPath $repoRoot

foreach ($hook in @("pre-commit", "pre-push")) {
    $hookFile = Join-Path $repoRoot (".githooks/" + $hook)
    if (-not (Test-Path -LiteralPath $hookFile -PathType Leaf)) {
        throw "Required hook file is missing: $hookFile"
    }
}

$currentPath = & git config --local --get core.hooksPath 2>$null
$configExitCode = $LASTEXITCODE
if ($configExitCode -eq 0 -and $currentPath -and $currentPath.Trim() -ne ".githooks") {
    throw "This clone already uses core.hooksPath='$($currentPath.Trim())'. Review that configuration before replacing it."
}
if ($configExitCode -gt 1) {
    throw "Could not read this clone's core.hooksPath setting."
}

& git config --local core.hooksPath ".githooks"
if ($LASTEXITCODE -ne 0) {
    throw "Git could not configure core.hooksPath."
}

Write-Host ""
Write-Host "Folio Git hooks are installed for this clone." -ForegroundColor Green
Write-Host "Pre-commit: staged whitespace check."
Write-Host "Pre-push: exact Node.js version from .nvmrc, then npm run check:update."
Write-Host "These hooks also apply to GitHub Desktop when it uses this local checkout."
Write-Host "To uninstall, run: git config --local --unset core.hooksPath"
