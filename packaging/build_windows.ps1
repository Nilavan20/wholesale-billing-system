# PowerShell Build Script for Water Business Manager
Write-Host "========================================================" -ForegroundColor Cyan
Write-Host "Building Water Business Manager Windows Standalone App & Installer" -ForegroundColor Cyan
Write-Host "========================================================" -ForegroundColor Cyan

$ProjectRoot = (Get-Item $PSScriptRoot).Parent.FullName
Set-Location $ProjectRoot

Write-Host "[1/4] Verifying Python Virtual Environment..." -ForegroundColor Yellow
$PythonExe = Join-Path $ProjectRoot ".venv\Scripts\python.exe"
$PyInstallerExe = Join-Path $ProjectRoot ".venv\Scripts\pyinstaller.exe"

if (-not (Test-Path $PyInstallerExe)) {
    $PythonExe = Join-Path $ProjectRoot "venv\Scripts\python.exe"
    $PyInstallerExe = Join-Path $ProjectRoot "venv\Scripts\pyinstaller.exe"
}

if (-not (Test-Path $PyInstallerExe)) {
    Write-Error "PyInstaller not found in .venv or venv. Please run pip install pyinstaller."
    exit 1
}

Write-Host "[2/4] Running PyInstaller..." -ForegroundColor Yellow
& $PyInstallerExe --noconfirm --workpath "$ProjectRoot\build" --distpath "$ProjectRoot\dist" "$ProjectRoot\packaging\water_business_manager.spec"

if ($LASTEXITCODE -ne 0) {
    Write-Error "PyInstaller build failed with exit code $LASTEXITCODE."
    exit $LASTEXITCODE
}

Write-Host "PyInstaller executable generated at: $ProjectRoot\dist\WaterBusinessManager\WaterBusinessManager.exe" -ForegroundColor Green

Write-Host "[3/4] Searching for Inno Setup Compiler (ISCC.exe)..." -ForegroundColor Yellow
$IsccCandidates = @(
    "C:\Program Files (x86)\Inno Setup 6\ISCC.exe",
    "C:\Program Files\Inno Setup 6\ISCC.exe",
    "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe",
    "C:\Program Files (x86)\Inno Setup 5\ISCC.exe",
    "C:\Program Files\Inno Setup 5\ISCC.exe"
)

$IsccExe = $null
foreach ($cand in $IsccCandidates) {
    if (Test-Path $cand) {
        $IsccExe = $cand
        break
    }
}

if (-not $IsccExe) {
    $cmd = Get-Command iscc.exe -ErrorAction SilentlyContinue
    if ($cmd) {
        $IsccExe = $cmd.Source
    }
}

if ($IsccExe) {
    Write-Host "Found Inno Setup Compiler at: $IsccExe" -ForegroundColor Green
    Write-Host "[4/4] Building Windows Installer with Inno Setup..." -ForegroundColor Yellow
    & "$IsccExe" "$ProjectRoot\packaging\installer.iss"
    if ($LASTEXITCODE -eq 0) {
        $InstallerPath = Join-Path $ProjectRoot "dist\WaterBusinessManager_Setup.exe"
        if (Test-Path $InstallerPath) {
            $InstallerItem = Get-Item $InstallerPath
            $SizeMB = [math]::Round($InstallerItem.Length / 1MB, 2)
            Write-Host "========================================================" -ForegroundColor Green
            Write-Host "Windows Installer successfully generated!" -ForegroundColor Green
            Write-Host "Path: $($InstallerItem.FullName)" -ForegroundColor Green
            Write-Host "Size: $SizeMB MB ($($InstallerItem.Length) bytes)" -ForegroundColor Green
            Write-Host "========================================================" -ForegroundColor Green
        }
    } else {
        Write-Error "Inno Setup compilation failed with exit code $LASTEXITCODE."
        exit $LASTEXITCODE
    }
} else {
    Write-Warning "Inno Setup Compiler (ISCC.exe) not found. Skipped installer compilation. The standalone directory is ready at $ProjectRoot\dist\WaterBusinessManager"
}
