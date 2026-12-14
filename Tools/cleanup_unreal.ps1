<#
.SYNOPSIS
  Frees disk space left over from the Unreal Engine version of this project.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File Tools\cleanup_unreal.ps1           # list what would be removed, with sizes
  powershell -ExecutionPolicy Bypass -File Tools\cleanup_unreal.ps1 -Delete   # actually remove it

Removes only these, if they exist:
  * Unreal build/cache folders inside this project (Binaries, Intermediate, Saved,
    DerivedDataCache, Plugins, Content, Config, Source, .vs, *.sln)
  * Unreal's shared caches in your user profile (%LOCALAPPDATA%\UnrealEngine,
    %LOCALAPPDATA%\UnrealBuildTool)
It never removes the engines themselves or Visual Studio: it prints how to uninstall
those, because the Epic launcher and the Visual Studio Installer keep track of them.
#>
param([switch]$Delete)

$ErrorActionPreference = 'Continue'
$Root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path

function SizeOf($path) {
    try { (Get-ChildItem -LiteralPath $path -Recurse -Force -File -ErrorAction SilentlyContinue | Measure-Object -Property Length -Sum).Sum } catch { 0 }
}
function Fmt($bytes) { if (-not $bytes) { return '0 MB' }; if ($bytes -ge 1GB) { '{0:N1} GB' -f ($bytes / 1GB) } else { '{0:N0} MB' -f ($bytes / 1MB) } }

$targets = @()
foreach ($name in 'Binaries', 'Intermediate', 'Saved', 'DerivedDataCache', 'Plugins', 'Content', 'Config', 'Source', '.vs', 'Build') {
    $p = Join-Path $Root $name
    if (Test-Path -LiteralPath $p) { $targets += $p }
}
Get-ChildItem -LiteralPath $Root -Filter '*.sln' -File -ErrorAction SilentlyContinue | ForEach-Object { $targets += $_.FullName }
Get-ChildItem -LiteralPath $Root -Filter '*.uproject' -File -ErrorAction SilentlyContinue | ForEach-Object { $targets += $_.FullName }
if ($env:LOCALAPPDATA) {
    foreach ($name in 'UnrealEngine', 'UnrealBuildTool') {
        $p = Join-Path $env:LOCALAPPDATA $name
        if (Test-Path -LiteralPath $p) { $targets += $p }
    }
}

Write-Host "Unreal leftovers for $Root" -ForegroundColor Cyan
$total = 0
foreach ($t in $targets) {
    $s = SizeOf $t
    $total += $s
    Write-Host ("  {0,10}  {1}" -f (Fmt $s), $t)
}
if (-not $targets) { Write-Host '  nothing left to clean in the project or the Unreal caches' }
Write-Host ("  {0,10}  total" -f (Fmt $total)) -ForegroundColor Yellow

if ($Delete -and $targets) {
    foreach ($t in $targets) {
        Remove-Item -LiteralPath $t -Recurse -Force -ErrorAction SilentlyContinue
        if (Test-Path -LiteralPath $t) { Write-Host "  could not remove $t (close Unreal / Visual Studio and run again)" -ForegroundColor Red }
    }
    Write-Host ("Freed about {0}." -f (Fmt $total)) -ForegroundColor Green
} elseif ($targets) {
    Write-Host 'Nothing was deleted. Run again with -Delete to remove these.' -ForegroundColor Yellow
}

# Engines and tools: report sizes, explain how to uninstall properly.
Write-Host ''
Write-Host 'Bigger items to uninstall yourself (not touched by this script):' -ForegroundColor Cyan
$engines = @()
foreach ($base in @((Join-Path $env:USERPROFILE 'Epic Games'), "$env:ProgramFiles\Epic Games")) {
    if ($base -and (Test-Path -LiteralPath $base)) {
        Get-ChildItem -LiteralPath $base -Directory -Filter 'UE_*' -ErrorAction SilentlyContinue | ForEach-Object { $engines += $_.FullName }
    }
}
foreach ($e in $engines) { Write-Host ("  {0,10}  {1}" -f (Fmt (SizeOf $e)), $e) }
Write-Host '  Unreal Engine: Epic Games Launcher > Library (or Develop > Tools) > the ... menu on each engine > Uninstall.'
Write-Host '  Visual Studio (only if you do not use it for anything else): Windows Settings > Apps > Installed apps > Visual Studio > Uninstall,'
Write-Host '    or keep it and remove just "Game development with C++" in the Visual Studio Installer > Modify.'
Write-Host '  Epic Games Launcher (only if you do not play Epic games): Windows Settings > Apps > Installed apps > Epic Games Launcher > Uninstall.'
