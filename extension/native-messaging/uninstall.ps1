<# Remove the Diver native messaging host registry entries on Windows. #>
$ErrorActionPreference = "SilentlyContinue"

$keys = @(
    "HKCU:\Software\Google\Chrome\NativeMessagingHosts\com.diver.native_host",
    "HKCU:\Software\Microsoft\Edge\NativeMessagingHosts\com.diver.native_host",
    "HKCU:\Software\BraveSoftware\Brave-Browser\NativeMessagingHosts\com.diver.native_host",
    "HKCU:\Software\Chromium\NativeMessagingHosts\com.diver.native_host"
)
foreach ($key in $keys) {
    if (Test-Path $key) {
        Remove-Item $key -Recurse -Force
        Write-Host "Removed: $key"
    }
}
Write-Host "Done." -ForegroundColor Green
