[CmdletBinding()]
param(
    [switch]$SkipPlaywrightCli,
    [switch]$SkipBrowserInstall
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Set-Location $repoRoot

if (-not (Get-Command npx.cmd -ErrorAction SilentlyContinue)) {
    throw 'Node.js/npm is required. Install the Folio-supported Node.js 24.15+ runtime first.'
}

$nodeVersion = (& node.exe --version).Trim()
if ($LASTEXITCODE -ne 0 -or $nodeVersion -notmatch '^v(\d+)\.(\d+)\.(\d+)') {
    throw 'Unable to determine the installed Node.js version.'
}
$major = [int]$Matches[1]
$minor = [int]$Matches[2]
$patch = [int]$Matches[3]
$installedVersion = [version]::new($major, $minor, $patch)
if ($installedVersion -lt [version]'24.15.0') {
    throw "Folio requires Node.js 24.15+. Found $nodeVersion."
}

function Invoke-Npx {
    param([Parameter(Mandatory)][string[]]$Arguments)
    & npx.cmd @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw "Command failed (exit $LASTEXITCODE): npx $($Arguments -join ' ')"
    }
}

Write-Host 'Installing curated Addy Osmani Agent Skills into .agents/skills ...' -ForegroundColor Cyan
Invoke-Npx @(
    '--yes', 'skills', 'add', 'addyosmani/agent-skills',
    '--skill', 'code-review-and-quality',
    '--skill', 'test-driven-development',
    '--skill', 'debugging-and-error-recovery',
    '--skill', 'security-and-hardening',
    '--skill', 'frontend-ui-engineering',
    '--skill', 'accessibility-engineering',
    '--skill', 'performance-optimization',
    '--skill', 'documentation-and-adrs',
    '--agent', 'codex', '--copy', '--yes'
)

Write-Host 'Installing focused ECC skills into .agents/skills ...' -ForegroundColor Cyan
Invoke-Npx @(
    '--yes', 'skills', 'add', 'affaan-m/ECC',
    '--skill', 'backend-patterns',
    '--skill', 'frontend-patterns',
    '--skill', 'e2e-testing',
    '--skill', 'mcp-dependency-review',
    '--skill', 'module-governance',
    '--skill', 'security-review',
    '--skill', 'verification-loop',
    '--skill', 'tdd-workflow',
    '--agent', 'codex', '--copy', '--yes'
)

Write-Host 'Installing Modern Web Guidance into .agents/skills ...' -ForegroundColor Cyan
Invoke-Npx @(
    '--yes', 'skills', 'add', 'GoogleChrome/modern-web-guidance',
    '--skill', 'modern-web-guidance',
    '--agent', 'codex', '--copy', '--yes'
)

if (-not $SkipPlaywrightCli) {
    Write-Host 'Installing Microsoft Playwright CLI globally ...' -ForegroundColor Cyan
    & npm.cmd install --global '@playwright/cli@latest'
    if ($LASTEXITCODE -ne 0) {
        throw "Playwright CLI installation failed (exit $LASTEXITCODE)."
    }

    $npmGlobalPrefix = (& npm.cmd prefix --global).Trim()
    $playwrightCommand = Join-Path $npmGlobalPrefix 'playwright-cli.cmd'
    if (-not (Test-Path -LiteralPath $playwrightCommand)) {
        throw "Playwright CLI command was not found at $playwrightCommand. Check npm's global prefix and PATH."
    }

    & $playwrightCommand install --skills=agents
    if ($LASTEXITCODE -ne 0) {
        throw "Playwright CLI skill installation failed (exit $LASTEXITCODE)."
    }

    if (-not $SkipBrowserInstall) {
        Write-Host 'Installing the Chromium browser for local UI verification ...' -ForegroundColor Cyan
        & $playwrightCommand install-browser chromium
        if ($LASTEXITCODE -ne 0) {
            throw "Playwright Chromium installation failed (exit $LASTEXITCODE)."
        }
    }
}

Write-Host ''
Write-Host 'Agent capability installation completed.' -ForegroundColor Green
Write-Host 'Review .agents/skills/ and skills-lock.json before committing them.'
Write-Host 'Ruflo runtime was intentionally not initialized; see docs/development/agent-capabilities.md.'
