<#
.SYNOPSIS
  Checks (and optionally fixes) everything Wolfpack City needs on Windows, then builds and runs it.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File Tools/setup/check_setup.ps1            # check only
  powershell -ExecutionPolicy Bypass -File Tools/setup/check_setup.ps1 -Fix       # + fix what it can
  powershell -ExecutionPolicy Bypass -File Tools/setup/check_setup.ps1 -Fix -Build -Run

  -Fix    downloads Cesium for Unreal into Plugins\ if missing, sets UE_ROOT, runs git lfs install, creates the pipeline venv and installs its packages.
  -Build  compiles WolfpackCityEditor (log: Saved/Logs/wolf_build.log).
  -Run    opens the editor; if L_NCState does not exist yet it runs Tools/editor/create_level.py first.
  -Game   with -Run: start the game directly (no editor UI) instead.
  -Safe   with -Run: start with DirectX 11 (no ray tracing, lighter on the GPU) after a GPU crash.
  -UERoot path to the engine (e.g. "D:\Epic\UE_5.7") if it is not found automatically.

Never prints or reads token values: it only reports whether Cesium settings exist.
#>
param(
    [switch]$Fix,
    [switch]$Build,
    [switch]$Run,
    [switch]$Game,
    [string]$UERoot,
    [switch]$Safe
)

$ErrorActionPreference = 'Continue'
$Root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$Project = Join-Path $Root 'WolfpackCity.uproject'
$script:Failures = 0
$script:Warnings = 0

function Ok($msg)   { Write-Host "  [ OK ] $msg" -ForegroundColor Green }
function Bad($msg)  { Write-Host "  [FAIL] $msg" -ForegroundColor Red; $script:Failures++ }
function Warn($msg) { Write-Host "  [WARN] $msg" -ForegroundColor Yellow; $script:Warnings++ }
function Info($msg) { Write-Host "         $msg" -ForegroundColor Gray }
function Section($msg) { Write-Host ""; Write-Host "== $msg" -ForegroundColor Cyan }

function Get-EngineVersion($ue) {
    $f = Join-Path $ue 'Engine\Build\Build.version'
    if (-not (Test-Path $f)) { return $null }
    $v = Get-Content $f -Raw | ConvertFrom-Json
    return "$($v.MajorVersion).$($v.MinorVersion).$($v.PatchVersion)"
}

function Find-Engine([string]$Want) {
    $candidates = @()
    foreach ($hive in 'HKLM:\SOFTWARE\EpicGames\Unreal Engine', 'HKLM:\SOFTWARE\WOW6432Node\EpicGames\Unreal Engine') {
        if (Test-Path $hive) {
            Get-ChildItem $hive -ErrorAction SilentlyContinue | ForEach-Object {
                $dir = (Get-ItemProperty $_.PSPath -ErrorAction SilentlyContinue).InstalledDirectory
                if ($dir) { $candidates += $dir }
            }
        }
    }
    # Engines installed by the Epic Games Launcher, wherever they live.
    $dat = if ($env:ProgramData) { Join-Path $env:ProgramData 'Epic\UnrealEngineLauncher\LauncherInstalled.dat' } else { '' }
    if ($dat -and (Test-Path $dat)) {
        try {
            (Get-Content $dat -Raw | ConvertFrom-Json).InstallationList | Where-Object { $_.AppName -like 'UE_5*' } | ForEach-Object { $candidates += $_.InstallLocation }
        } catch { }
    }
    # Default "Epic Games" folders on every drive.
    # The new Epic launcher installs engines under the user profile (C:\Users\<you>\Epic Games\UE_5.x).
    $bases = @("$env:ProgramFiles\Epic Games")
    if ($env:USERPROFILE) { $bases += (Join-Path $env:USERPROFILE 'Epic Games') }
    Get-PSDrive -PSProvider FileSystem -ErrorAction SilentlyContinue | ForEach-Object {
        $bases += (Join-Path $_.Root 'Program Files\Epic Games')
        $bases += (Join-Path $_.Root 'Epic Games')
    }
    foreach ($base in ($bases | Select-Object -Unique)) {
        if (Test-Path $base) {
            Get-ChildItem $base -Directory -Filter 'UE_5*' -ErrorAction SilentlyContinue | ForEach-Object { $candidates += $_.FullName }
        }
    }
    # Epic Games Launcher per-app manifests (works for the new launcher too).
    $manifests = if ($env:ProgramData) { Join-Path $env:ProgramData 'Epic\EpicGamesLauncher\Data\Manifests' } else { '' }
    if ($manifests -and (Test-Path $manifests)) {
        Get-ChildItem $manifests -Filter '*.item' -ErrorAction SilentlyContinue | ForEach-Object {
            try {
                $m = Get-Content $_.FullName -Raw | ConvertFrom-Json
                if ($m.InstallLocation -and (Test-Path (Join-Path $m.InstallLocation 'Engine\Build\Build.version'))) { $candidates += $m.InstallLocation }
            } catch { }
        }
    }
    # Engines registered by the editor itself (source builds, some launcher installs).
    if (Test-Path 'HKCU:\Software\Epic Games\Unreal Engine\Builds') {
        (Get-ItemProperty 'HKCU:\Software\Epic Games\Unreal Engine\Builds' -ErrorAction SilentlyContinue).PSObject.Properties |
            Where-Object { $_.Name -notlike 'PS*' } | ForEach-Object { $candidates += $_.Value }
    }
    # Last resort: look a few folders deep on every drive for an Unreal engine folder.
    $known = @($candidates | Where-Object { $_ -and (Test-Path (Join-Path $_ 'Engine\Build\Build.version')) })
    if ($known.Count -eq 0) {
        Get-PSDrive -PSProvider FileSystem -ErrorAction SilentlyContinue | Where-Object { $_.Root -match '^[A-Z]:\\$' } | ForEach-Object {
            Get-ChildItem $_.Root -Directory -Recurse -Depth 3 -ErrorAction SilentlyContinue |
                Where-Object { $_.Name -match '^(UE_?5|Unreal ?Engine)' -and (Test-Path (Join-Path $_.FullName 'Engine\Build\Build.version')) } |
                ForEach-Object { $candidates += $_.FullName }
        }
    }
    $best = $null; $bestVer = [version]'0.0'; $match = $null
    foreach ($c in ($candidates | Select-Object -Unique)) {
        $v = Get-EngineVersion $c
        if (-not $v -or -not (Test-Path (Join-Path $c 'Engine\Build\BatchFiles\Build.bat'))) { continue }
        $script:AllEngines += "$v at $c"
        if ($Want -and -not $match -and $v.StartsWith("$Want.")) { $match = $c }
        if ([version]$v -gt $bestVer) { $best = $c; $bestVer = [version]$v }
    }
    if ($match) { return $match }
    return $best
}

function Find-NetFxSdk {
    # Same registry keys Unreal's build tool reads (both registry views).
    foreach ($key in 'HKLM:\SOFTWARE\Microsoft\Microsoft SDKs\NETFXSDK', 'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Microsoft SDKs\NETFXSDK') {
        if (Test-Path $key) {
            foreach ($v in (Get-ChildItem $key -ErrorAction SilentlyContinue | Sort-Object PSChildName -Descending)) {
                $dir = (Get-ItemProperty $v.PSPath -ErrorAction SilentlyContinue).KitsInstallationFolder
                if ($dir -and (Test-Path $dir)) { return $v.PSChildName }
            }
        }
    }
    return $null
}

function MajorMinor($v) { if ($v) { return (($v -split '\.')[0..1]) -join '.' } return '' }

Write-Host "Wolfpack City setup check  ($Root)" -ForegroundColor White

# ---------------------------------------------------------------------------
# -Fix: download Cesium for Unreal from its GitHub releases into Plugins\ when it is not there yet,
# choosing the newest engine version that both Cesium ships and this PC has installed.
$script:AllEngines = @()
$cesiumDir = Join-Path $Root 'Plugins\CesiumForUnreal'
if ($Fix -and (Test-Path (Join-Path $cesiumDir 'CesiumForUnreal.uplugin')) -and -not (Test-Path (Join-Path $cesiumDir 'Binaries')) -and -not (Test-Path (Join-Path $cesiumDir '.wolf_asset'))) {
    Info 'Plugins\CesiumForUnreal is the source-only package; replacing it with the prebuilt one.'
    Remove-Item $cesiumDir -Recurse -Force
}
if ($Fix -and -not (Get-ChildItem (Join-Path $Root 'Plugins') -Recurse -Depth 3 -Filter 'CesiumForUnreal.uplugin' -ErrorAction SilentlyContinue)) {
    Section 'Installing Cesium for Unreal'
    try {
        [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
        $ProgressPreference = 'SilentlyContinue'
        $null = Find-Engine ''
        $installed = @($script:AllEngines | ForEach-Object { MajorMinor (($_ -split ' at ')[0]) } | Sort-Object { [version]$_ } -Descending -Unique)
        $release = Invoke-RestMethod -UseBasicParsing -Uri 'https://api.github.com/repos/CesiumGS/cesium-unreal/releases/latest' -Headers @{ 'User-Agent' = 'wolfpackcity-setup' }
        $zips = @($release.assets | Where-Object { $_.name -match '^CesiumForUnreal-(\d)(\d)-.*\.zip$' })
        $offered = @($zips | ForEach-Object { if ($_.name -match '^CesiumForUnreal-(\d)(\d)-') { "$($Matches[1]).$($Matches[2])" } } | Sort-Object { [version]$_ } -Descending -Unique)
        Info "Cesium $($release.tag_name) is built for Unreal: $($offered -join ', '). Installed here: $(if ($installed) { $installed -join ', ' } else { 'none found' })"
        $pick = $installed | Where-Object { $offered -contains $_ } | Select-Object -First 1
        if (-not $pick) { $pick = $offered | Select-Object -First 1 }
        $forPick = @($zips | Where-Object { $_.name -like ("CesiumForUnreal-" + ($pick -replace '\.', '') + "-*") })
        $asset = $forPick | Where-Object { $_.name -notmatch 'SourceOnly' } | Select-Object -First 1
        if (-not $asset) { $asset = $forPick | Select-Object -First 1 }
        $tmp = Join-Path $env:TEMP $asset.name
        Info "downloading $($asset.name) ($([math]::Round($asset.size / 1MB)) MB) ..."
        Invoke-WebRequest -UseBasicParsing -Uri $asset.browser_download_url -OutFile $tmp
        $pluginsDir = Join-Path $Root 'Plugins'
        New-Item -ItemType Directory -Force -Path $pluginsDir | Out-Null
        $unzip = Join-Path $env:TEMP 'wolf_cesium_unzip'
        if (Test-Path $unzip) { Remove-Item $unzip -Recurse -Force }
        Expand-Archive -Path $tmp -DestinationPath $unzip -Force
        $up = Get-ChildItem $unzip -Recurse -Filter 'CesiumForUnreal.uplugin' | Select-Object -First 1
        Move-Item $up.DirectoryName (Join-Path $pluginsDir 'CesiumForUnreal')
        Set-Content -Path (Join-Path $pluginsDir 'CesiumForUnreal\.wolf_asset') -Value $asset.name
        Remove-Item $tmp, $unzip -Recurse -Force -ErrorAction SilentlyContinue
        Ok "Cesium for Unreal $($release.tag_name) for Unreal $pick installed in Plugins\CesiumForUnreal"
        if ($installed -notcontains $pick) {
            Bad "Cesium needs Unreal $pick, which is not installed. Epic launcher > Develop > Tools > 'Unreal Engine' card > the gear next to Install > choose $pick > Install. Then run this again."
        }
    } catch {
        Warn "Could not download Cesium automatically: $($_.Exception.Message)"
    }
}

# A Cesium plugin unzipped into the project's Plugins folder pins the engine version.
$script:AllEngines = @()
$ProjectCesium = Get-ChildItem (Join-Path $Root 'Plugins') -Recurse -Depth 3 -Filter 'CesiumForUnreal.uplugin' -ErrorAction SilentlyContinue | Select-Object -First 1
$WantEngine = ''
if ($ProjectCesium) {
    try { $WantEngine = MajorMinor ((Get-Content $ProjectCesium.FullName -Raw | ConvertFrom-Json).EngineVersion) } catch { }
}

Section 'Unreal Engine'
$UE = $env:UE_ROOT
if ($UERoot) {
    $UE = $UERoot
    if ($Fix -and (Test-Path (Join-Path $UE 'Engine\Build\BatchFiles\Build.bat'))) {
        [Environment]::SetEnvironmentVariable('UE_ROOT', $UE, 'User'); $env:UE_ROOT = $UE
    }
}
if (-not $UE) { $UE = [Environment]::GetEnvironmentVariable('UE_ROOT', 'User') }
if ($UE -and -not (Test-Path (Join-Path $UE 'Engine\Build\BatchFiles\Build.bat'))) {
    Warn "UE_ROOT is set to '$UE' but that is not an engine folder."
    $UE = $null
}
if ($UE -and $WantEngine -and -not $UERoot -and ((MajorMinor (Get-EngineVersion $UE)) -ne $WantEngine)) {
    Info "UE_ROOT points at $(Get-EngineVersion $UE) but the Cesium plugin is for $WantEngine; looking for a $WantEngine engine."
    $UE = $null
}
if (-not $UE) {
    $found = Find-Engine $WantEngine
    $foundMatches = (-not $WantEngine) -or ((MajorMinor (Get-EngineVersion $found)) -eq $WantEngine)
    if ($found) {
        if ($Fix -and $foundMatches) {
            [Environment]::SetEnvironmentVariable('UE_ROOT', $found, 'User')
            $env:UE_ROOT = $found
            Ok "UE_ROOT set to $found (new terminals pick it up)"
        } else {
            Warn "UE_ROOT is not set (or is the wrong version); found an engine at $found (run with -Fix to use it)"
        }
        $UE = $found
    } else {
        if ($script:AllEngines) { Info ("engines found: " + ($script:AllEngines -join '; ')) }
        Bad 'No Unreal Engine 5.x found. Epic Games Launcher > Unreal Engine > Library > Engine Versions > + > pick the newest 5.x > Install. If it is installed somewhere unusual, rerun with -UERoot "<folder that contains Engine>".'
    }
} else {
    Ok "UE_ROOT = $UE"
}
$UEVersion = $null
if ($UE) {
    $UEVersion = Get-EngineVersion $UE
    if ($UEVersion -and ([version]$UEVersion -ge [version]'5.7')) { Ok "Engine version $UEVersion" }
    elseif ($UEVersion) { Warn "Engine version $UEVersion; the project targets 5.7 or newer. Older 5.x may need code fixes." }
    if ($WantEngine -and $UEVersion -and ((MajorMinor $UEVersion) -ne $WantEngine)) {
        if ($script:AllEngines) { Info ("engines found: " + ($script:AllEngines -join '; ')) }
        Bad "The Cesium plugin in Plugins\ is for Unreal $WantEngine, but the engine used is $UEVersion. Install Unreal $WantEngine too: Epic launcher > Develop > Tools > Unreal Engine > the gear next to Install > pick $WantEngine."
    }
    $assoc = ((Get-Content $Project -Raw) | ConvertFrom-Json).EngineAssociation
    $mm = MajorMinor $UEVersion
    $engineFitsCesium = (-not $WantEngine) -or ($mm -eq $WantEngine)
    if ($UEVersion -and $assoc -ne $mm -and $engineFitsCesium) {
        if ($Fix) {
            $text = Get-Content $Project -Raw
            $text = [regex]::Replace($text, '"EngineAssociation"\s*:\s*"[^"]*"', "`"EngineAssociation`": `"$mm`"")
            [IO.File]::WriteAllText($Project, $text)
            Ok "WolfpackCity.uproject now opens with Unreal $mm (was $assoc)"
        } else {
            Warn "WolfpackCity.uproject asks for Unreal $assoc but the engine is $mm (run with -Fix)"
        }
    }
    if (-not (Test-Path (Join-Path $UE 'Engine\Binaries\Win64\UnrealEditor.exe'))) { Bad "UnrealEditor.exe missing under $UE (incomplete install?)" }
}

# ---------------------------------------------------------------------------
Section 'Cesium for Unreal plugin'
$cesium = $ProjectCesium
$searchDirs = @((Join-Path $Root 'Plugins'))
if ($UE) { $searchDirs += (Join-Path $UE 'Engine\Plugins\Marketplace'); $searchDirs += (Join-Path $UE 'Engine\Plugins') }
foreach ($d in $searchDirs) {
    if (-not $cesium -and (Test-Path $d)) {
        $cesium = Get-ChildItem $d -Recurse -Depth 3 -Filter 'CesiumForUnreal.uplugin' -ErrorAction SilentlyContinue | Select-Object -First 1
    }
}
if ($cesium) {
    $p = Get-Content $cesium.FullName -Raw | ConvertFrom-Json
    Ok "Cesium for Unreal $($p.VersionName) at $($cesium.DirectoryName)"
    $UEMajorMinor = if ($UEVersion) { (($UEVersion -split '\.')[0..1]) -join '.' } else { '' }
    if ($p.EngineVersion -and $UEMajorMinor -and -not $p.EngineVersion.StartsWith($UEMajorMinor)) {
        Warn "Plugin was built for engine $($p.EngineVersion) but you have ${UEVersion}: install the matching version from Fab."
    }
} else {
    Bad 'Cesium for Unreal is not installed. Epic Games Launcher > Fab > search "Cesium for Unreal" > Install to Engine (your 5.x version).'
}

# ---------------------------------------------------------------------------
Section 'Visual Studio 2022 or 2026 (C++ toolchain)'
$vswhere = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
if (Test-Path $vswhere) {
    $vs = & $vswhere -latest -products * -version '[17.8,19.0)' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath 2>$null
    $vsName = & $vswhere -latest -products * -version '[17.8,19.0)' -property displayName 2>$null
    if ($vs) {
        Ok "$vsName with the MSVC x64 compiler ($vs)"
        $gameWorkload = & $vswhere -latest -products * -version '[17.8,19.0)' -requires Microsoft.VisualStudio.Workload.NativeGame -property installationPath 2>$null
        # Unreal's build tool needs the .NET Framework SDK (4.6+), which ships with the
        # "Game development with C++" workload; without it the build stops at SwarmInterface.
        $netfx = Find-NetFxSdk
        if (-not $netfx -or -not $gameWorkload) {
            $vsSetup = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\setup.exe'
            if ($Fix -and (Test-Path $vsSetup)) {
                Info 'adding "Game development with C++" and the .NET Framework 4.8 SDK to Visual Studio.'
                Info 'Windows will ask for administrator permission: click Yes. This can take several minutes.'
                $vsArgs = @('modify', '--installPath', "`"$vs`"", '--add', 'Microsoft.VisualStudio.Workload.NativeGame',
                            '--add', 'Microsoft.Net.Component.4.8.SDK', '--add', 'Microsoft.Net.Component.4.8.TargetingPack',
                            '--includeRecommended', '--passive', '--norestart')
                try {
                    $proc = Start-Process $vsSetup -ArgumentList $vsArgs -Verb RunAs -Wait -PassThru
                    Info "Visual Studio Installer finished (exit $($proc.ExitCode))."
                } catch {
                    Warn "Visual Studio Installer did not run: $($_.Exception.Message)"
                }
                $netfx = Find-NetFxSdk
                $gameWorkload = & $vswhere -latest -products * -version '[17.8,19.0)' -requires Microsoft.VisualStudio.Workload.NativeGame -property installationPath 2>$null
            }
        }
        if ($netfx) { Ok ".NET Framework SDK $netfx" }
        else { Bad '.NET Framework SDK (4.6+) missing; Unreal cannot build without it. Run with -Fix, or: Visual Studio Installer > Modify > Individual components > tick ".NET Framework 4.8 SDK" (and the "Game development with C++" workload) > Modify.' }
        if (-not $gameWorkload) { Warn 'Workload "Game development with C++" not found: Visual Studio Installer > Modify > tick it (adds the Unreal integration).' }
    } else {
        Bad 'Visual Studio 2022 (17.8+) with "Desktop development with C++" not found. Visual Studio Installer > Modify > tick "Desktop development with C++" and "Game development with C++".'
    }
} else {
    Bad 'Visual Studio is not installed (vswhere.exe missing). Install Visual Studio 2022 Community with "Game development with C++".'
}
$sdk = Join-Path ${env:ProgramFiles(x86)} 'Windows Kits\10\Include'
if ((Test-Path $sdk) -and (Get-ChildItem $sdk -Directory -Filter '10.*' -ErrorAction SilentlyContinue)) {
    $latestSdk = (Get-ChildItem $sdk -Directory -Filter '10.*' | Sort-Object Name | Select-Object -Last 1).Name
    Ok "Windows SDK $latestSdk"
} else {
    Bad 'Windows 10/11 SDK not found: Visual Studio Installer > Modify > Individual components > "Windows 11 SDK".'
}

# ---------------------------------------------------------------------------
Section 'Git and Git LFS'
if (Get-Command git -ErrorAction SilentlyContinue) {
    Ok ((git --version) -join ' ')
    $lfs = git lfs version 2>$null
    if ($LASTEXITCODE -eq 0 -and $lfs) {
        Ok $lfs
        $hooks = git -C $Root config --get filter.lfs.process 2>$null
        if (-not $hooks) {
            if ($Fix) { git -C $Root lfs install | Out-Null; Ok 'ran git lfs install' }
            else { Warn 'Git LFS not initialised for your user (run with -Fix, or: git lfs install)' }
        }
    } else {
        Bad 'Git LFS missing: install from https://git-lfs.com then run git lfs install.'
    }
} else {
    Bad 'Git is not installed (https://git-scm.com).'
}

# ---------------------------------------------------------------------------
Section 'Python 3.11+ and the data pipeline venv'
$py = $null
foreach ($cand in @(@('py', '-3'), @('python'), @('python3'))) {
    $exe = $cand[0]
    if (Get-Command $exe -ErrorAction SilentlyContinue) {
        $args2 = @(); if ($cand.Count -gt 1) { $args2 = $cand[1..($cand.Count - 1)] }
        $ver = & $exe @args2 -c "import sys; print('%d.%d' % sys.version_info[:2])" 2>$null
        if ($LASTEXITCODE -eq 0 -and $ver -and ([version]$ver -ge [version]'3.11')) { $py = @{ Exe = $exe; Args = $args2; Ver = $ver }; break }
    }
}
if ($py) { Ok "Python $($py.Ver) ($($py.Exe))" } else { Warn 'Python 3.11+ not found (only needed for the map-data pipeline). Install from python.org and tick "Add to PATH".' }
$venvPy = Join-Path $Root 'Tools\pipeline\.venv\Scripts\python.exe'
if (-not (Test-Path $venvPy) -and $py -and $Fix) {
    Info 'creating Tools/pipeline/.venv ...'
    & $py.Exe @($py.Args) -m venv (Join-Path $Root 'Tools\pipeline\.venv')
}
if (Test-Path $venvPy) {
    & $venvPy -c "import requests, numpy, PIL, tifffile, pytest" 2>$null
    if ($LASTEXITCODE -ne 0) {
        if ($Fix) {
            Info 'installing pipeline packages ...'
            & $venvPy -m pip install --quiet --disable-pip-version-check -r (Join-Path $Root 'Tools\pipeline\requirements.txt')
            & $venvPy -c "import requests, numpy, PIL, tifffile, pytest" 2>$null
        }
    }
    if ($LASTEXITCODE -eq 0) { Ok 'pipeline venv has its packages' }
    else { Warn 'pipeline venv is missing packages (run with -Fix)' }
} elseif ($py) {
    Warn 'pipeline venv not created (run with -Fix)'
}

# ---------------------------------------------------------------------------
Section 'Project content'
$quinn = Join-Path $Root 'Content\Characters\Mannequins\Meshes\SKM_Quinn_Simple.uasset'
if (Test-Path $quinn) { Ok 'Third Person mannequin present' }
else { Warn 'Third Person mannequin not added (the player shows as a grey cylinder). Editor: Content Browser > Add > Add Feature or Content Pack > Third Person > Add to Project.' }
$cesiumSettings = Join-Path $Root 'Content\CesiumSettings'
if ((Test-Path $cesiumSettings) -and (Get-ChildItem $cesiumSettings -Recurse -Filter '*.uasset' -ErrorAction SilentlyContinue)) {
    Ok 'Cesium ion settings exist (project token created; value not read)'
} else {
    Warn 'No Cesium project token yet: the 3D campus will not stream. Editor: Window > Cesium > Connect to Cesium ion, sign in, then Token > Create New Project Default Token.'
}
$level = Join-Path $Root 'Content\WolfpackCity\Maps\L_NCState.umap'
$hasLevel = Test-Path $level
if ($hasLevel) { Ok 'Level L_NCState exists' } else { Warn 'Level L_NCState not created yet (-Run creates it with Tools/editor/create_level.py).' }
$pois = Join-Path $Root 'data\processed\pois.json'
if (Test-Path $pois) {
    if ((Get-Content $pois -Raw) -match '"source":\s*"osm"') { Ok 'pois.json built from OpenStreetMap' }
    else { Warn 'pois.json holds approximate fallback positions (run Tools/pipeline/build_all.py for real ones; optional).' }
}
$dll = Join-Path $Root 'Binaries\Win64\UnrealEditor-WolfpackCity.dll'
if (Test-Path $dll) { Ok "Game module built ($((Get-Item $dll).LastWriteTime))" } else { Info 'Game module not built yet (use -Build).' }

# ---------------------------------------------------------------------------
if ($Build) {
    Section 'Build'
    if (-not $UE) { Bad 'cannot build without Unreal Engine'; }
    elseif ($WantEngine -and ((MajorMinor $UEVersion) -ne $WantEngine)) { Bad "skipping the build: Cesium needs Unreal $WantEngine and the engine found is $UEVersion" }
    else {
        $logDir = Join-Path $Root 'Saved\Logs'; New-Item -ItemType Directory -Force -Path $logDir | Out-Null
        $log = Join-Path $logDir 'wolf_build.log'
        Info "building WolfpackCityEditor Win64 Development (log: $log) ..."
        & (Join-Path $UE 'Engine\Build\BatchFiles\Build.bat') WolfpackCityEditor Win64 Development "-Project=$Project" -WaitMutex -NoHotReloadFromIDE 2>&1 | Tee-Object -FilePath $log | Out-Null
        $code = $LASTEXITCODE
        $errs = @(Select-String -Path $log -Pattern 'error [A-Z]+\d+|: error|: fatal error|^ERROR|Error:|error LNK' | Select-Object -First 40)
        $warns = @(Select-String -Path $log -Pattern 'warning [A-Z]+\d+|: warning' | Where-Object { $_.Path -and $_.Line -notmatch 'Plugins\\CesiumForUnreal' })
        $diag = if ($code -eq 0) { $warns } else { $errs }
        if ($code -eq 0) {
            Ok 'Build succeeded'
            if ($diag) { Warn "$(@($diag).Count) warning line(s): see the log (CLAUDE.md rule 4: fix them)" }
        } else {
            Bad "Build failed (exit $code). First errors:"
            if (-not $errs) { $errs = @(Get-Content $log | Select-Object -Last 25 | ForEach-Object { [pscustomobject]@{ Line = $_ } }) }
            $errs | ForEach-Object { Write-Host "    $($_.Line.Trim())" -ForegroundColor Red }
            Info "Paste $log (or these lines) to Claude to fix."
        }
    }
}

if ($Run) {
    Section 'Run'
    $editor = if ($UE) { Join-Path $UE 'Engine\Binaries\Win64\UnrealEditor.exe' } else { $null }
    $extra = @()
    if ($Safe) { $extra += '-dx11'; Info 'safe mode: DirectX 11, no ray tracing' }
    if (-not $editor -or -not (Test-Path $editor)) { Bad 'UnrealEditor.exe not found' }
    elseif (-not (Test-Path (Join-Path $Root 'Binaries\Win64\UnrealEditor-WolfpackCity.dll'))) { Bad 'game module not built: run with -Build first' }
    elseif (-not $hasLevel) {
        Info 'opening the editor and creating L_NCState (Tools/editor/create_level.py); press Play when it says "ready".'
        Start-Process $editor -ArgumentList (@("`"$Project`"") + $extra + @("-ExecutePythonScript=`"$(Join-Path $Root 'Tools\editor\create_level.py')`""))
        Ok 'editor launched'
    } elseif ($Game) {
        Start-Process $editor -ArgumentList (@("`"$Project`"", '-game', '-windowed', '-ResX=1600', '-ResY=900', '-log') + $extra)
        Ok 'game launched (~ opens the console; wolfhelp lists commands)'
    } else {
        Start-Process $editor -ArgumentList (@("`"$Project`"") + $extra)
        Ok 'editor launched: press Play (Alt+P)'
    }
}

Write-Host ""
if ($script:Failures -gt 0) {
    Write-Host "$($script:Failures) problem(s) and $($script:Warnings) warning(s). Fix the [FAIL] lines first (run with -Fix for the automatic ones)." -ForegroundColor Red
    exit 1
}
Write-Host "No blocking problems; $($script:Warnings) warning(s)." -ForegroundColor Green
exit 0
