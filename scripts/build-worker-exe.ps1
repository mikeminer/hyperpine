$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$workerDir = Join-Path $root "worker-exe"
$guiProject = Join-Path $root "worker-gui\HyperPineWorkerGui.csproj"
$distDir = Join-Path $root "dist"
$publicDownloadsDir = Join-Path $root "public\downloads"
$corePath = Join-Path $distDir "hyperpine-worker-core.exe"
$guiPath = Join-Path $distDir "hyperpine-worker.exe"
$envExamplePath = Join-Path $distDir "hyperpine-worker.env.example"
$zipName = "hyperpine-worker-windows-v5.zip"
$zipPath = Join-Path $distDir $zipName
$tempZipPath = Join-Path $distDir ("hyperpine-worker-windows-v5." + [guid]::NewGuid().ToString("N") + ".zip")
$publicZipPath = Join-Path $publicDownloadsDir $zipName

New-Item -ItemType Directory -Force -Path $distDir | Out-Null
New-Item -ItemType Directory -Force -Path $publicDownloadsDir | Out-Null

Push-Location $workerDir
try {
    $env:CGO_ENABLED = "0"
    go build -trimpath -ldflags "-s -w" -o $corePath .
}
finally {
    Pop-Location
}

dotnet publish $guiProject `
    -c Release `
    -r win-x64 `
    --self-contained true `
    -p:PublishSingleFile=true `
    -p:IncludeNativeLibrariesForSelfExtract=true `
    -o $distDir

Copy-Item -LiteralPath (Join-Path $workerDir "hyperpine-worker.env.example") -Destination $envExamplePath -Force

Compress-Archive `
    -LiteralPath $guiPath, $corePath, $envExamplePath `
    -DestinationPath $tempZipPath `
    -Force

$distZipUpdated = $false
try {
    if (Test-Path -LiteralPath $zipPath) {
        Remove-Item -LiteralPath $zipPath -Force
    }
    Copy-Item -LiteralPath $tempZipPath -Destination $zipPath -Force
    $distZipUpdated = $true
}
catch {
    Write-Warning "Could not replace $zipPath. The fresh archive is still available at $tempZipPath. $($_.Exception.Message)"
}

$publicZipUpdated = $false
try {
    if (Test-Path -LiteralPath $publicZipPath) {
        Remove-Item -LiteralPath $publicZipPath -Force
    }
    Copy-Item -LiteralPath $tempZipPath -Destination $publicZipPath -Force
    $publicZipUpdated = $true
}
catch {
    Write-Warning "Could not replace $publicZipPath. The previous site download was left in place. $($_.Exception.Message)"
}

if ($publicZipUpdated) {
    try {
        Remove-Item -LiteralPath $tempZipPath -Force
    }
    catch {
        Write-Warning "Could not remove temporary archive $tempZipPath. $($_.Exception.Message)"
    }
}

Write-Host "Built $guiPath"
Write-Host "Built $corePath"
if ($distZipUpdated) {
    Write-Host "Created $zipPath"
}
else {
    Write-Warning "Fresh dist archive kept at $tempZipPath"
}
if ($publicZipUpdated) {
    Write-Host "Published site download $publicZipPath"
}
else {
    Write-Warning "Site download was not replaced because the existing ZIP is locked: $publicZipPath"
}
Write-Host "Download hyperpine-worker.env from the web app after wallet login, or import it in the GUI."
