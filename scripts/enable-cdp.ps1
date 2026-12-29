# Safely adds --remote-debugging-port=0 --remote-debugging-address=127.0.0.1
# to Antigravity Windows shortcuts so agy-plugin-zh can attach over loopback CDP.
# Pass -Undo to remove these flags.
param(
  [switch]$Undo,
  [string[]]$ShortcutDirectories = @(
    [Environment]::GetFolderPath('Desktop'),
    [Environment]::GetFolderPath('CommonDesktopDirectory'),
    [Environment]::GetFolderPath('StartMenu'),
    [Environment]::GetFolderPath('CommonStartMenu'),
    (Join-Path $env:APPDATA 'Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar')
  )
)

$ErrorActionPreference = 'Stop'
$switchName = '--remote-debugging-port'
$switchText = "$switchName=0"
$switchPattern = "(^|\s)$([regex]::Escape($switchName))(=\S*)?(?=\s|$)"
$addressName = '--remote-debugging-address'
$addressText = "$addressName=127.0.0.1"
$addressAnyPattern = "(^|\s)$([regex]::Escape($addressName))(=|\s|$)"
$addressOwnPattern = "(^|\s)$([regex]::Escape($addressText))(?=\s|$)"

function Test-NonLoopbackAddress([string]$arguments) {
  $flags = [regex]::Matches($arguments, '(?i)(^|\s)--remote-debugging-address(?=\s|=|$)')
  $values = [regex]::Matches($arguments, '(?i)(^|\s)--remote-debugging-address(?:=|\s+)([^\s]+)')
  if ($flags.Count -ne $values.Count) { return $true }
  foreach ($m in $values) {
    $v = $m.Groups[2].Value.Trim([char[]]@([char]34, [char]39))
    if ($v -notin @('127.0.0.1', 'localhost', '::1', '[::1]')) { return $true }
  }
  return $false
}

$shell = New-Object -ComObject WScript.Shell
$shortcuts = @(foreach ($dir in ($ShortcutDirectories | Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -Unique)) {
  foreach ($file in Get-ChildItem -LiteralPath $dir -Recurse -Filter '*.lnk' -ErrorAction SilentlyContinue) {
    try {
      $link = $shell.CreateShortcut($file.FullName)
      if ($link.TargetPath -and (Split-Path -Leaf $link.TargetPath) -ieq 'Antigravity.exe') {
        [pscustomobject]@{
          Path      = $file.FullName
          Link      = $link
          HasSwitch = ([string]$link.Arguments -match $switchPattern)
          Unsafe    = (Test-NonLoopbackAddress ([string]$link.Arguments))
        }
      }
    } catch {
      continue
    }
  }
})

if ($shortcuts.Count -eq 0) {
  Write-Host "[agy-plugin-zh] No Antigravity shortcuts found. Start with: Antigravity.exe $switchText $addressText" -ForegroundColor Yellow
  exit 1
}

foreach ($sc in $shortcuts) {
  $argsNow = [string]$sc.Link.Arguments
  if ($Undo) {
    if (-not $sc.HasSwitch) {
      Write-Host "[agy-plugin-zh] Unchanged: $($sc.Path)"
      continue
    }
    $next = (($argsNow -replace $switchPattern, '') -replace $addressOwnPattern, '').Trim()
  } else {
    if ($sc.HasSwitch) {
      Write-Host "[agy-plugin-zh] Already enabled: $($sc.Path)" -ForegroundColor Green
      continue
    }
    if ($sc.Unsafe) {
      Write-Host "[agy-plugin-zh] Skipped (non-loopback $addressName detected): $($sc.Path)" -ForegroundColor Yellow
      continue
    }
    $addrPart = if ($argsNow -match $addressAnyPattern) { '' } else { " $addressText" }
    $next = "$argsNow $switchText$addrPart".Trim()
  }

  try {
    $sc.Link.Arguments = $next
    $sc.Link.Save()
    Write-Host "[agy-plugin-zh] Updated: $($sc.Path)" -ForegroundColor Green
  } catch {
    Write-Host "[agy-plugin-zh] Could not update (try Administrator PowerShell): $($sc.Path)" -ForegroundColor Yellow
  }
}

Write-Host "[agy-plugin-zh] Done. Fully quit and reopen Antigravity from one of these shortcuts."
