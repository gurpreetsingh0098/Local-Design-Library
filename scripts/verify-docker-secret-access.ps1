Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

function Invoke-Docker {
  param(
    [Parameter(Mandatory = $true)][string[]]$Arguments,
    [Parameter(Mandatory = $true)][string]$Label
  )

  $previousPreference = $ErrorActionPreference

  try {
    # Docker writes normal progress messages to stderr.
    # Capture them without treating them as terminating errors.
    $ErrorActionPreference = 'Continue'
    $output = & docker @Arguments 2>&1
    $exitCode = $LASTEXITCODE
  }
  finally {
    $ErrorActionPreference = $previousPreference
  }

  $outputText = ($output | ForEach-Object { "$_" }) -join [Environment]::NewLine

  if ($exitCode -ne 0) {
    throw "$Label failed (exit code $exitCode): $outputText"
  }

  return $outputText
}

function Get-ContainerId {
  param(
    [Parameter(Mandatory = $true)][string]$Service,
    [bool]$IncludeStopped = $false
  )
  $arguments = @('compose', 'ps')
  if ($IncludeStopped) { $arguments += '-a' }
  $arguments += @('-q', $Service)
  $id = (Invoke-Docker -Arguments $arguments -Label "Find $Service container").Trim()
  if (-not $id) { throw "The $Service container is not running. Start the default Compose stack first." }
  return $id
}

function Assert-SecretMounts {
  param(
    [Parameter(Mandatory = $true)][string]$Service,
    [Parameter(Mandatory = $true)][string[]]$Required,
    [string[]]$Forbidden = @(),
    [bool]$IncludeStopped = $false
  )
  $id = Get-ContainerId -Service $Service -IncludeStopped $IncludeStopped
  $raw = Invoke-Docker -Arguments @('inspect', $id) -Label "Inspect $Service container"
  $container = @($raw | ConvertFrom-Json)[0]
  $mounts = @($container.Mounts | Where-Object { $_.Destination -like '/run/secrets/*' })
  foreach ($name in $Required) {
    $destination = "/run/secrets/$name"
    $mount = @($mounts | Where-Object { $_.Destination -eq $destination })
    if ($mount.Count -ne 1) { throw "$Service must receive exactly one $destination mount." }
    if ($mount[0].RW) { throw "$destination is writable in $Service; secret mounts must be read-only." }
  }
  foreach ($name in $Forbidden) {
    $destination = "/run/secrets/$name"
    if (@($mounts | Where-Object { $_.Destination -eq $destination }).Count -ne 0) {
      throw "$Service must not receive $destination."
    }
  }
  Write-Host "PASS: $Service secret mount scope and read-only flags"
}


function Assert-NodeSecretAccessOneShot {
  param(
    [Parameter(Mandatory = $true)][string]$Service,
    [Parameter(Mandatory = $true)][string[]]$Required,
    [string[]]$Forbidden = @()
  )
  $requiredBase64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes((ConvertTo-Json -InputObject @($Required) -Compress)))
  $forbiddenBase64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes((ConvertTo-Json -InputObject @($Forbidden) -Compress)))
  $check = "import fs from 'node:fs'; const required = JSON.parse(Buffer.from('$requiredBase64','base64').toString('utf8')); const forbidden = JSON.parse(Buffer.from('$forbiddenBase64','base64').toString('utf8')); for (const name of required) fs.accessSync('/run/secrets/' + name, fs.constants.R_OK); for (const name of forbidden) if (fs.existsSync('/run/secrets/' + name)) throw new Error('Unexpected secret mount: ' + name);"
  Invoke-Docker -Arguments @('compose', 'run', '--rm', '--no-deps', '--entrypoint', 'node', $Service, '--input-type=module', '-e', $check) -Label "Check $Service secret file access" | Out-Null
  Write-Host "PASS: $Service can read only its assigned secret files as its configured user"
}

function Assert-NodeSecretAccess {
  param(
    [Parameter(Mandatory = $true)][string]$Service,
    [Parameter(Mandatory = $true)][string[]]$Required,
    [string[]]$Forbidden = @()
  )
  $requiredBase64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes((ConvertTo-Json -InputObject @($Required) -Compress)))
  $forbiddenBase64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes((ConvertTo-Json -InputObject @($Forbidden) -Compress)))
  $check = "import fs from 'node:fs'; const required = JSON.parse(Buffer.from('$requiredBase64','base64').toString('utf8')); const forbidden = JSON.parse(Buffer.from('$forbiddenBase64','base64').toString('utf8')); for (const name of required) fs.accessSync('/run/secrets/' + name, fs.constants.R_OK); for (const name of forbidden) if (fs.existsSync('/run/secrets/' + name)) throw new Error('Unexpected secret mount: ' + name);"
  Invoke-Docker -Arguments @('compose', 'exec', '-T', $Service, 'node', '--input-type=module', '-e', $check) -Label "Check $Service secret file access" | Out-Null
  Write-Host "PASS: $Service can read only its assigned secret files as its configured user"
}

Assert-SecretMounts -Service 'app' -Required @('db_password', 'auth_password', 'session_secret') -Forbidden @('db_root_password', 'db_worker_password', 'db_migrator_password')
Assert-SecretMounts -Service 'worker' -Required @('db_worker_password') -Forbidden @('db_root_password', 'db_password', 'db_migrator_password', 'auth_password', 'session_secret')
Assert-SecretMounts -Service 'provision-db-users' -Required @('db_root_password', 'db_password', 'db_worker_password', 'db_migrator_password') -Forbidden @('auth_password', 'session_secret') -IncludeStopped $true
Assert-SecretMounts -Service 'migrate' -Required @('db_migrator_password') -Forbidden @('db_root_password', 'db_password', 'db_worker_password', 'auth_password', 'session_secret') -IncludeStopped $true
Assert-SecretMounts -Service 'grant-db-users' -Required @('db_root_password', 'db_password', 'db_worker_password', 'db_migrator_password') -Forbidden @('auth_password', 'session_secret') -IncludeStopped $true
Assert-SecretMounts -Service 'db' -Required @('db_password', 'db_root_password') -Forbidden @('auth_password', 'session_secret')

Assert-NodeSecretAccess -Service 'app' -Required @('db_password', 'auth_password', 'session_secret') -Forbidden @('db_root_password', 'db_worker_password', 'db_migrator_password')
Assert-NodeSecretAccess -Service 'worker' -Required @('db_worker_password') -Forbidden @('db_root_password', 'db_password', 'db_migrator_password', 'auth_password', 'session_secret')
Assert-NodeSecretAccessOneShot -Service 'provision-db-users' -Required @('db_root_password', 'db_password', 'db_worker_password', 'db_migrator_password') -Forbidden @('auth_password', 'session_secret')
Assert-NodeSecretAccessOneShot -Service 'migrate' -Required @('db_migrator_password') -Forbidden @('db_root_password', 'db_password', 'db_worker_password', 'auth_password', 'session_secret')
Assert-NodeSecretAccessOneShot -Service 'grant-db-users' -Required @('db_root_password', 'db_password', 'db_worker_password', 'db_migrator_password') -Forbidden @('auth_password', 'session_secret')

$dbCheck = 'test -r /run/secrets/db_password && test -r /run/secrets/db_root_password && test ! -e /run/secrets/db_worker_password && test ! -e /run/secrets/db_migrator_password && test ! -e /run/secrets/auth_password && test ! -e /run/secrets/session_secret && test ! -w /run/secrets/db_root_password'
Invoke-Docker -Arguments @('compose', 'exec', '-T', 'db', 'sh', '-ec', $dbCheck) -Label 'Check database secret file access' | Out-Null
Write-Host 'PASS: MariaDB can read its assigned files and cannot write to the root secret mount'

$toolsCheck = 'test -r /run/secrets/db_root_password && test ! -e /run/secrets/db_password && test ! -e /run/secrets/db_worker_password && test ! -e /run/secrets/db_migrator_password && test ! -e /run/secrets/auth_password && test ! -e /run/secrets/session_secret && test ! -w /run/secrets/db_root_password'
Invoke-Docker -Arguments @('compose', '--profile', 'maintenance', 'run', '--rm', '--no-deps', '--entrypoint', 'sh', 'db-tools', '-ec', $toolsCheck) -Label 'Check maintenance secret file access' | Out-Null
Write-Host 'PASS: maintenance can read only the root secret through its read-only mount'
Write-Host 'All Docker secret access checks passed.'
