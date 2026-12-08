# DigiTell Ops — run on your own Windows computer (needs Docker Desktop).
# One-line install (PowerShell):
#   powershell -ExecutionPolicy Bypass -Command "iwr -useb https://raw.githubusercontent.com/omarmohamed-eng/pg/digitell-ops/run-local/install.ps1 | iex"
# Secrets are generated on this computer and stay in %USERPROFILE%\DigiTell-Ops\.env.local
$ErrorActionPreference = 'Continue'
$Dir = Join-Path $env:USERPROFILE 'DigiTell-Ops'
$Zip = 'https://github.com/omarmohamed-eng/pg/archive/refs/heads/digitell-ops.zip'
function Fail($m) { Write-Host "`n[X] $m" -ForegroundColor Red; Read-Host 'Press Enter to close'; exit 1 }

Write-Host '== DigiTell Ops: local install' -ForegroundColor Cyan
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
  Start-Process 'https://www.docker.com/products/docker-desktop/'
  Fail 'Docker Desktop is not installed. Install it (page opened), start it, then run this command again.'
}
docker info *> $null
if ($LASTEXITCODE -ne 0) { Fail 'Docker Desktop is not running. Open it, wait for "Engine running", then run this command again.' }

Write-Host '== Downloading the latest code'
$tmpZip = Join-Path $env:TEMP 'digitell-ops.zip'
$tmpDir = Join-Path $env:TEMP 'digitell-ops-src'
try { Invoke-WebRequest $Zip -OutFile $tmpZip -UseBasicParsing } catch { Fail "Download failed: $_" }
if (Test-Path $tmpDir) { Remove-Item $tmpDir -Recurse -Force }
Expand-Archive $tmpZip -DestinationPath $tmpDir -Force
$src = Get-ChildItem $tmpDir -Directory | Select-Object -First 1
New-Item -ItemType Directory -Force -Path $Dir | Out-Null
Copy-Item -Path (Join-Path $src.FullName '*') -Destination $Dir -Recurse -Force

$envFile = Join-Path $Dir '.env.local'
if (-not (Test-Path $envFile)) {
  docker volume inspect digitell-local_dbdata *> $null
  if ($LASTEXITCODE -eq 0) { Fail 'Existing DigiTell data was found but .env.local is missing. Restore it, or delete the old data on purpose: docker volume rm digitell-local_dbdata' }
  $email = Read-Host 'Your email (first admin)'
  $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
  $k = New-Object byte[] 32; $rng.GetBytes($k); $key = [Convert]::ToBase64String($k)
  $p = New-Object byte[] 24; $rng.GetBytes($p); $pw = -join ($p | ForEach-Object { $_.ToString('x2') })
  @("POSTGRES_PASSWORD=$pw", "APP_ENCRYPTION_KEY=$key", "PUBLIC_URL=http://localhost:3000", "BOOTSTRAP_ADMIN_EMAIL=$email") | Set-Content -Path $envFile -Encoding ascii
}

Write-Host '== Building and starting (first time takes a few minutes)'
Set-Location $Dir
docker compose --env-file .env.local up -d --build
if ($LASTEXITCODE -ne 0) { Fail 'Docker could not start the app. Send the error above to Claude.' }

Write-Host '== Waiting for the app'
$ok = $false
for ($i = 0; $i -lt 90; $i++) {
  try { if ((Invoke-WebRequest 'http://localhost:3000/healthz' -UseBasicParsing -TimeoutSec 3).StatusCode -eq 200) { $ok = $true; break } } catch {}
  Start-Sleep -Seconds 2
}
if (-not $ok) { Fail 'The app did not answer. Run: docker compose logs web' }

# Desktop shortcut to start it again later
$desk = [Environment]::GetFolderPath('Desktop')
Set-Content -Path (Join-Path $desk 'DigiTell Ops.bat') -Encoding ascii -Value "@echo off`r`ncd /d `"$Dir`"`r`ndocker compose --env-file .env.local up -d`r`ntimeout /t 5 >nul`r`nstart http://localhost:3000"

$link = (docker compose --env-file .env.local logs web 2>&1 | Out-String | Select-String -Pattern 'http://localhost:3000/invite/[A-Za-z0-9_-]+' -AllMatches).Matches | Select-Object -Last 1
Write-Host "`n==============================================" -ForegroundColor Green
Write-Host ' DigiTell Ops is running: http://localhost:3000' -ForegroundColor Green
Write-Host ' A "DigiTell Ops" shortcut was added to your Desktop.'
if ($link) { Write-Host ' Opening your one-time admin link to set your password...'; Start-Process $link.Value }
else { Start-Process 'http://localhost:3000' }
Write-Host '=============================================='
Read-Host 'Press Enter to close'
