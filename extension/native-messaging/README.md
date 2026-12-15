# Diver native messaging host — Windows setup

Chrome / Edge / Brave talk to the Diver desktop app over **Native Messaging**.
That requires two things to exist on disk:

1. A **manifest JSON** describing the host (path + allowed origins)
2. A **per-user registry entry** the browser reads to find that manifest

If you see `Specified native messaging host not found.`, one of those two is
missing. Run the install script to create both.

## Install

```powershell
# 1. Build the native host binary (once, or after Rust changes)
cd ..\..\src-tauri
cargo build --bin diver-native-host

# 2. Find your extension ID at chrome://extensions/ (toggle Developer mode)
#    Looks like: abcdefghijklmnopqrstuvwxyzabcdef

# 3. Run the installer
cd ..\extension\native-messaging
.\install.ps1 -ExtensionId <YOUR_EXTENSION_ID>
```

## What it does

- Renders `com.diver.native_host.json` from the template, filling in
  `path` (absolute path to `diver-native-host.exe`) and `allowed_origins`
  (your extension ID).
- Writes the manifest path to `HKCU\Software\<browser>\NativeMessagingHosts\com.diver.native_host`
  for Chrome, Edge, Brave, and Chromium. Whichever browser the extension is
  loaded in will find the host.

## Re-run when

- You **reload the unpacked extension** from a different folder (Chrome
  re-derives the ID from the path → new ID → manifest needs updating).
- You move the repo to a new folder (the binary path in the manifest goes
  stale).
- You switch from `cargo build` (debug) to `cargo build --release` and want
  the release binary used. Pass `-HostExe` explicitly:

  ```powershell
  .\install.ps1 -ExtensionId <ID> -HostExe "..\..\src-tauri\target\release\diver-native-host.exe"
  ```

## Uninstall

```powershell
.\uninstall.ps1
```

## How to verify it's hooked up

1. `chrome://extensions/` → reload Diver Saver
2. Open the extension's service worker DevTools (Inspect views: service worker)
3. In the console:
   ```js
   chrome.runtime.sendNativeMessage("com.diver.native_host", { action: "ping" }, console.log)
   ```
   You should get `{ok: true, data: {type: "pong", data: {version: "0.1.0"}}}`.
4. If you get `Specified native messaging host not found`, the registry
   entry isn't there — re-run `install.ps1`.
5. If you get `Native host has exited`, the binary crashed. Check the
   console for a stderr dump (Chrome forwards it).

## Stable extension ID (optional)

The unpacked extension's ID changes whenever you load it from a new
directory. To pin it, generate an RSA keypair and add the public key to
`extension/manifest.json`:

```json
{
  "key": "MIIBIjANBgkqhkiG9w0BAQEFAA..."
}
```

The key generator is outside the scope of this script — Chrome's docs
explain it (`chrome.runtime.id` always equals SHA-256 of the public key,
truncated, mapped to `[a-p]`).

## Production install

For an installed (MSI) Diver:
- Bundle `diver-native-host.exe` next to `diver.exe` in `Program Files\Diver`
- Bundle a manifest JSON pointing to it
- Have the installer add the same registry entries pointing to that manifest
- Use the published Chrome Web Store extension ID in `allowed_origins`

This dev script is for unpacked / local development only.
