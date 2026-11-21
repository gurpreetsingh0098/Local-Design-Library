$ErrorActionPreference = 'Stop'
$portOpen = Test-NetConnection -ComputerName 127.0.0.1 -Port 3306 -InformationLevel Quiet -WarningAction SilentlyContinue
if ($portOpen) { exit 0 }

$server = Get-ChildItem -Path (Join-Path $env:ProgramFiles 'MariaDB*\bin\mariadbd.exe') -File -ErrorAction SilentlyContinue |
  Sort-Object FullName -Descending |
  Select-Object -First 1
if (-not $server) {
  Write-Error 'MariaDB server was not found under Program Files.'
  exit 1
}

$installRoot = Split-Path (Split-Path $server.FullName -Parent) -Parent
$config = Join-Path $installRoot 'data\my.ini'
if (-not (Test-Path -LiteralPath $config)) {
  Write-Error 'MariaDB configuration file was not found.'
  exit 1
}
$log = Join-Path $PSScriptRoot 'data\mariadb.log'
New-Item -ItemType Directory -Force -Path (Split-Path $log -Parent) | Out-Null
$process = Start-Process -FilePath $server.FullName -ArgumentList @(
  "--defaults-file=`"$config`"",
  '--bind-address=127.0.0.1',
  '--console',
  "--log-error=`"$log`""
) -WindowStyle Hidden -PassThru

for ($attempt = 0; $attempt -lt 20; $attempt++) {
  Start-Sleep -Seconds 1
  if (Test-NetConnection -ComputerName 127.0.0.1 -Port 3306 -InformationLevel Quiet -WarningAction SilentlyContinue) { exit 0 }
  $process.Refresh()
  if ($process.HasExited) { break }
}
if (Test-Path -LiteralPath $log) { Get-Content -LiteralPath $log -Tail 12 }
Write-Error 'MariaDB did not start on 127.0.0.1:3306.'
exit 1
