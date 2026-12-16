# SamCode installer for Windows ([S06] §7, [S16] T8, Task 8.4)
# Usage: irm https://samcode.dev/install.ps1 | iex
$ErrorActionPreference = 'Stop'

$Repo = if ($env:SAMCODE_REPO) { $env:SAMCODE_REPO } else { 'samcode-org/samcode' }
$Version = if ($env:SAMCODE_VERSION) { $env:SAMCODE_VERSION } else { 'latest' }
$InstallDir = if ($env:SAMCODE_INSTALL_DIR) { $env:SAMCODE_INSTALL_DIR } else { Join-Path $env:LOCALAPPDATA 'samcode\bin' }

$Arch = switch ([System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture) {
  'Arm64' { 'arm64' }
  default { 'x64' }
}

$Asset = "samcode-windows-$Arch.zip"
$BaseUrl = if ($Version -eq 'latest') {
  "https://github.com/$Repo/releases/latest/download"
} else {
  "https://github.com/$Repo/releases/download/$Version"
}

$TmpDir = Join-Path ([System.IO.Path]::GetTempPath()) ("samcode-install-" + [System.Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $TmpDir -Force | Out-Null

try {
  $ZipPath = Join-Path $TmpDir $Asset
  $SumsPath = Join-Path $TmpDir 'SHA256SUMS'
  Write-Host "Downloading $Asset..."
  Invoke-WebRequest -Uri "$BaseUrl/$Asset" -OutFile $ZipPath -UseBasicParsing
  Invoke-WebRequest -Uri "$BaseUrl/SHA256SUMS" -OutFile $SumsPath -UseBasicParsing

  $MatchLine = Get-Content $SumsPath | Where-Object { $_ -match "\s+$Asset$" } | Select-Object -First 1
  if (-not $MatchLine) { throw "Checksum entry for $Asset not found in SHA256SUMS." }
  $Expected = ($MatchLine -split '\s+')[0].ToLowerInvariant()
  $Actual = (Get-FileHash -Path $ZipPath -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($Expected -ne $Actual) {
    throw "Checksum mismatch for $Asset! Expected $Expected, got $Actual."
  }

  New-Item -ItemType Directory -Path $InstallDir -Force | Out-Null
  Expand-Archive -Path $ZipPath -DestinationPath $TmpDir -Force
  $DestExe = Join-Path $InstallDir 'samcode.exe'
  if (Test-Path $DestExe) {
    Move-Item -Path $DestExe -Destination "$DestExe.old" -Force -ErrorAction SilentlyContinue
  }
  Copy-Item -Path (Join-Path $TmpDir 'samcode.exe') -Destination $DestExe -Force

  $UserPath = [Environment]::GetEnvironmentVariable('Path', 'User')
  if ($UserPath -notlike "*$InstallDir*") {
    $NewPath = if ($UserPath) { "$UserPath;$InstallDir" } else { $InstallDir }
    [Environment]::SetEnvironmentVariable('Path', $NewPath, 'User')
    Write-Host "Added $InstallDir to user PATH. Restart your terminal to use 'samcode'."
  }

  Write-Host "Installed SamCode to $DestExe"
  & $DestExe --version
} finally {
  Remove-Item -Path $TmpDir -Recurse -Force -ErrorAction SilentlyContinue
}
