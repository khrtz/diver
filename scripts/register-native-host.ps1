param(
  [Parameter(Mandatory = $true)]
  [string] $ExtensionId,

  [string] $HostPath = "",
  [string] $ManifestPath = "",
  [ValidateSet("Chrome", "Vivaldi", "All")]
  [string] $Browser = "All"
)

$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$hostName = "com.diver.native_host"

if ([string]::IsNullOrWhiteSpace($HostPath)) {
  $HostPath = Join-Path $root "src-tauri\target\debug\diver-native-host.exe"
}

if (-not (Test-Path $HostPath)) {
  throw "Native host binary not found: $HostPath. Run npm run build:native-host first."
}

if ([string]::IsNullOrWhiteSpace($ManifestPath)) {
  $ManifestPath = Join-Path $root "native-host\$hostName.json"
}

$templatePath = Join-Path $root "native-host\$hostName.template.json"
$manifest = Get-Content $templatePath -Raw
$manifest = $manifest.Replace("__HOST_PATH__", ($HostPath -replace "\\", "\\\\"))
$manifest = $manifest.Replace("__EXTENSION_ID__", $ExtensionId)

New-Item -ItemType Directory -Path (Split-Path -Parent $ManifestPath) -Force | Out-Null
Set-Content -Path $ManifestPath -Value $manifest -Encoding UTF8

$registryKeys = @()
if ($Browser -eq "Chrome" -or $Browser -eq "All") {
  $registryKeys += "HKCU\Software\Google\Chrome\NativeMessagingHosts\$hostName"
}
if ($Browser -eq "Vivaldi" -or $Browser -eq "All") {
  $registryKeys += "HKCU\Software\Vivaldi\NativeMessagingHosts\$hostName"
}

foreach ($registryKey in $registryKeys) {
  & reg.exe add $registryKey /ve /d $ManifestPath /f | Out-Null
}

Write-Host "Registered $hostName for $Browser."
Write-Host "Manifest: $ManifestPath"
Write-Host "Host: $HostPath"
