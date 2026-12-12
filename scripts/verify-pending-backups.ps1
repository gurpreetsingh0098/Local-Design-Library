$ErrorActionPreference = 'Stop'

$repoRoot = Split-Path -Parent $PSScriptRoot
Push-Location $repoRoot
try {
    $arguments = @(
        'compose',
        '--file', 'compose.yaml',
        '--file', 'compose.backup-management.yaml',
        '--file', 'compose.recovery.yaml',
        '--profile', 'backup-management',
        '--profile', 'backup-verification',
        'run', '--rm', 'backup-verifier', '--pending'
    )
    & docker @arguments
    $composeExitCode = $LASTEXITCODE
} finally {
    Pop-Location
}

exit $composeExitCode
