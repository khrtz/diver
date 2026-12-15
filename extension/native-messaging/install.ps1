<#
.SYNOPSIS
    Register the Diver native messaging host with Chrome / Edge / Brave on
    Windows so the unpacked extension can call diver-native-host.exe.

.DESCRIPTION
    Native messaging requires two pieces:
      1. A manifest JSON describing the host (path + allowed extension IDs)
      2. A per-user registry entry the browser reads to find that manifest

    This script writes both. Run it once per machine, and again whenever the
    extension ID changes (every time you reload an unpacked extension into a
    new directory it gets a new ID).

.PARAMETER ExtensionId
    The chrome-extension:// ID for the loaded Diver Saver extension.
    Find it at chrome://extensions/ with Developer Mode on.

.PARAMETER HostExe
    Optional override for the diver-native-host.exe path. Defaults to the
    debug build at <repo>/src-tauri/target/debug/diver-native-host.exe;
    falls back to release if debug is missing.

.EXAMPLE
    .\install.ps1 -ExtensionId abcdefghijklmnopqrstuvwxyzabcdef

.EXAMPLE
    .\install.ps1 -ExtensionId abcdef... -HostExe "C:\Program Files\Diver\diver-native-host.exe"
#>
param(
    [Parameter(Mandatory = $true)]
    [string]$ExtensionId,

    [string]$HostExe
)

$ErrorActionPreference = "Stop"

$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$repoRoot = Resolve-Path (Join-Path $here "..\..")

# Locate the native host binary
if (-not $HostExe) {
    $debugExe = Join-Path $repoRoot "src-tauri\target\debug\diver-native-host.exe"
    $releaseExe = Join-Path $repoRoot "src-tauri\target\release\diver-native-host.exe"
    if (Test-Path $debugExe) {
        $HostExe = $debugExe
    } elseif (Test-Path $releaseExe) {
        $HostExe = $releaseExe
    } else {
        throw "diver-native-host.exe not found. Build it first: cd src-tauri && cargo build --bin diver-native-host"
    }
}

$HostExe = (Resolve-Path $HostExe).Path
Write-Host "Host binary  : $HostExe"
Write-Host "Extension ID : $ExtensionId"

# Render the manifest from the template
$template = Join-Path $here "com.diver.native_host.template.json"
$manifestOut = Join-Path $here "com.diver.native_host.json"
$content = Get-Content $template -Raw
# JSON-escape backslashes in the path for inclusion as a string literal
$pathEscaped = $HostExe -replace '\\', '\\'
$content = $content -replace "{{HOST_PATH}}", $pathEscaped
$content = $content -replace "{{EXTENSION_ID}}", $ExtensionId
[System.IO.File]::WriteAllText($manifestOut, $content, (New-Object System.Text.UTF8Encoding $false))
Write-Host "Manifest     : $manifestOut"

# Register in HKCU for each Chromium browser the user might run
$browsers = @(
    "HKCU:\Software\Google\Chrome\NativeMessagingHosts\com.diver.native_host",
    "HKCU:\Software\Microsoft\Edge\NativeMessagingHosts\com.diver.native_host",
    "HKCU:\Software\BraveSoftware\Brave-Browser\NativeMessagingHosts\com.diver.native_host",
    "HKCU:\Software\Chromium\NativeMessagingHosts\com.diver.native_host"
)
foreach ($key in $browsers) {
    New-Item -Path $key -Force | Out-Null
    Set-ItemProperty -Path $key -Name "(default)" -Value $manifestOut
    Write-Host "Registered   : $key"
}

Write-Host ""
Write-Host "Done. Reload the extension in chrome://extensions/ and try again." -ForegroundColor Green
