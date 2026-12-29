# Windows PowerShell installer for agy-plugin-zh (PowerShell 5.1+)
param(
  [switch]$Local,
  [switch]$Uninstall,
  [switch]$EnableCdp,
  [switch]$SkipCdpPrompt,
  [string]$ReleaseBaseUrl = "https://github.com/qinslake/agy-plugin-zh/releases/latest/download"
)

$ErrorActionPreference = "Stop"

$ConfigDir = if ($env:ANTIGRAVITY_CONFIG_DIR) { $env:ANTIGRAVITY_CONFIG_DIR } else { Join-Path $HOME ".gemini\config" }
$TargetDir = Join-Path $ConfigDir "plugins\agy-plugin-zh"

function Get-FileSha256Hex([string]$Path) {
  $algo = [Security.Cryptography.SHA256]::Create()
  try {
    $stream = [IO.File]::OpenRead($Path)
    try { return ([BitConverter]::ToString($algo.ComputeHash($stream))).Replace('-', '').ToLowerInvariant() }
    finally { $stream.Dispose() }
  } finally {
    $algo.Dispose()
  }
}

if ($Uninstall) {
  if (Test-Path -LiteralPath $TargetDir) {
    Remove-Item -LiteralPath $TargetDir -Recurse -Force
    Write-Host "[agy-plugin-zh] Uninstalled from: $TargetDir" -ForegroundColor Green
  } else {
    Write-Host "[agy-plugin-zh] Not installed at: $TargetDir" -ForegroundColor Yellow
  }
  Write-Host "Restart Antigravity if the plugin still appears in the UI."
  exit 0
}

# Non-blocking Node.js >= 22 preflight warning
$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCmd) {
  Write-Host "[agy-plugin-zh] Warning: Node.js was not found in PATH. Node.js >= 22 is required for the sidecar to run." -ForegroundColor Yellow
} else {
  $nodeVerRaw = (& node -v 2>$null | Out-String).Trim()
  if ($nodeVerRaw -match '^v(\d+)\.') {
    if ([int]$Matches[1] -lt 22) {
      Write-Host "[agy-plugin-zh] Warning: Detected Node.js $nodeVerRaw, but Node.js >= 22 is required." -ForegroundColor Yellow
    }
  }
}

$RepoRoot = if ($PSScriptRoot) { Split-Path -Parent $PSScriptRoot } else { $null }

if ($Local) {
  if (-not $RepoRoot -or -not (Test-Path -LiteralPath (Join-Path $RepoRoot "plugin.json"))) {
    throw "Cannot locate plugin.json for -Local install. Run this script from inside the cloned repository."
  }
  Write-Host "[agy-plugin-zh] Installing local copy -> $TargetDir"
  if (Test-Path -LiteralPath $TargetDir) {
    Remove-Item -LiteralPath $TargetDir -Recurse -Force
  }
  New-Item -ItemType Directory -Path $TargetDir -Force | Out-Null
  $SkipNames = @('.git', 'dist', 'node_modules')
  Get-ChildItem -LiteralPath $RepoRoot -Force | Where-Object { $SkipNames -notcontains $_.Name } | ForEach-Object {
    Copy-Item -LiteralPath $_.FullName -Destination (Join-Path $TargetDir $_.Name) -Recurse -Force
  }
} else {
  $TempRoot = Join-Path ([IO.Path]::GetTempPath()) ("agy-plugin-zh-" + [guid]::NewGuid().ToString("N"))
  New-Item -ItemType Directory -Path $TempRoot -Force | Out-Null
  try {
    $TarUrl = "$ReleaseBaseUrl/agy-plugin-zh.tar.gz"
    $ShaUrl = "$ReleaseBaseUrl/agy-plugin-zh.tar.gz.sha256"
    $TarFile = Join-Path $TempRoot "agy-plugin-zh.tar.gz"
    $ShaFile = Join-Path $TempRoot "agy-plugin-zh.tar.gz.sha256"

    Write-Host "[agy-plugin-zh] Downloading latest release & SHA-256 checksum..."
    Invoke-WebRequest -Uri $TarUrl -OutFile $TarFile -UseBasicParsing
    Invoke-WebRequest -Uri $ShaUrl -OutFile $ShaFile -UseBasicParsing

    $Expected = ((Get-Content -LiteralPath $ShaFile -Raw).Trim() -split "\s+")[0].ToLowerInvariant()
    $Actual = Get-FileSha256Hex $TarFile
    if (-not $Expected -or $Expected -ne $Actual) {
      throw "SHA-256 mismatch! Expected: $Expected, Actual: $Actual"
    }
    Write-Host "[agy-plugin-zh] SHA-256 verified: $Actual" -ForegroundColor Green

    $UnpackDir = Join-Path $TempRoot "unpacked"
    New-Item -ItemType Directory -Path $UnpackDir -Force | Out-Null
    tar -xzf $TarFile -C $UnpackDir
    if ($LASTEXITCODE -ne 0) {
      throw "Failed to extract agy-plugin-zh.tar.gz with tar."
    }

    $BundleDir = $UnpackDir
    if (-not (Test-Path -LiteralPath (Join-Path $BundleDir "plugin.json"))) {
      $Entries = @(Get-ChildItem -LiteralPath $UnpackDir -Force)
      if ($Entries.Count -eq 1 -and $Entries[0].PSIsContainer -and (Test-Path -LiteralPath (Join-Path $Entries[0].FullName "plugin.json"))) {
        $BundleDir = $Entries[0].FullName
      }
    }
    if (-not (Test-Path -LiteralPath (Join-Path $BundleDir "plugin.json"))) {
      throw "Extracted archive does not contain plugin.json."
    }

    if (Test-Path -LiteralPath $TargetDir) {
      Remove-Item -LiteralPath $TargetDir -Recurse -Force
    }
    New-Item -ItemType Directory -Path $TargetDir -Force | Out-Null
    Copy-Item -Path (Join-Path $BundleDir "*") -Destination $TargetDir -Recurse -Force
  } finally {
    Remove-Item -LiteralPath $TempRoot -Recurse -Force -ErrorAction SilentlyContinue
  }
}

Write-Host "[agy-plugin-zh] Installed -> $TargetDir" -ForegroundColor Green

$CdpScript = Join-Path $TargetDir "scripts\enable-cdp.ps1"
if (Test-Path -LiteralPath $CdpScript) {
  if ($EnableCdp) {
    Write-Host "[agy-plugin-zh] Configuring loopback CDP debug port on Antigravity shortcuts..."
    & $CdpScript
  } elseif (-not $SkipCdpPrompt) {
    & $CdpScript -Ask
  }
}

Write-Host ""
Write-Host "Next steps:"
Write-Host "  1. Ensure Antigravity starts with --remote-debugging-port=0 --remote-debugging-address=127.0.0.1"
Write-Host "     (Run: powershell -ExecutionPolicy Bypass -File `"$TargetDir\scripts\enable-cdp.ps1`")"
Write-Host "  2. Restart Antigravity to load the plugin & sidecar."
Write-Host "  3. Open control panel: sidecar://agy-plugin-zh/zh_translator/"
