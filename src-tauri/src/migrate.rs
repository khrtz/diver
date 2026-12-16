//! One-time move of the data folder from the old identifier.
//!
//! Before 0.1.1 the app identifier was `com.imagebox.app`, so the database,
//! models and WebView settings lived under `%APPDATA%\com.imagebox.app` and
//! `%LOCALAPPDATA%\com.imagebox.app`. On first launch under the new identifier
//! they are copied over. The old folders are left in place.

use std::path::Path;

pub const OLD_IDENTIFIER: &str = "com.imagebox.app";
const DB_FILE: &str = "imagebox.db";

pub fn from_old_identifier(identifier: &str) {
    if identifier == OLD_IDENTIFIER {
        return;
    }
    let (Some(roaming), Some(local)) = (std::env::var_os("APPDATA"), std::env::var_os("LOCALAPPDATA")) else {
        return;
    };
    let old_cfg = Path::new(&roaming).join(OLD_IDENTIFIER);
    let new_cfg = Path::new(&roaming).join(identifier);
    if new_cfg.join(DB_FILE).exists() || !old_cfg.join(DB_FILE).exists() {
        return;
    }
    let t = std::time::Instant::now();
    if let Err(e) = copy_config(&old_cfg, &new_cfg) {
        eprintln!("migrate: config copy failed: {}", e);
        // Leave no half-copied database behind, so the next launch retries.
        std::fs::remove_file(new_cfg.join(DB_FILE)).ok();
        return;
    }
    // WebView data holds the UI settings (theme, view mode, smart folders).
    let old_web = Path::new(&local).join(OLD_IDENTIFIER).join("EBWebView");
    let new_web = Path::new(&local).join(identifier).join("EBWebView");
    if old_web.is_dir() && !new_web.exists() {
        if let Err(e) = copy_dir(&old_web, &new_web, &|_| true) {
            eprintln!("migrate: webview copy failed: {}", e);
        }
    }
    eprintln!("migrate: copied {:?} -> {:?} in {:.1}s", old_cfg, new_cfg, t.elapsed().as_secs_f32());
}

fn copy_config(old: &Path, new: &Path) -> anyhow::Result<()> {
    std::fs::create_dir_all(new)?;
    copy_dir(old, new, &|name: &str| {
        !name.starts_with(DB_FILE) && !name.starts_with("backup_")
    })?;
    // VACUUM INTO gives a consistent copy even if the old build has the
    // database open. The database file is written last: its presence marks
    // the move as done.
    let src = rusqlite::Connection::open_with_flags(
        old.join(DB_FILE),
        rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY,
    )?;
    let dest = new.join(DB_FILE);
    src.execute("VACUUM INTO ?1", [dest.to_string_lossy().as_ref()])?;
    Ok(())
}

fn copy_dir(src: &Path, dest: &Path, keep: &dyn Fn(&str) -> bool) -> std::io::Result<()> {
    std::fs::create_dir_all(dest)?;
    for entry in std::fs::read_dir(src)? {
        let entry = entry?;
        let name = entry.file_name();
        let name_str = name.to_string_lossy();
        if !keep(&name_str) {
            continue;
        }
        let path = entry.path();
        if entry.file_type()?.is_dir() {
            copy_dir(&path, &dest.join(&name), &|_| true)?;
        } else {
            // Lock files of a running WebView can't be read; skip them.
            if let Err(e) = std::fs::copy(&path, dest.join(&name)) {
                eprintln!("migrate: skip {:?}: {}", path, e);
            }
        }
    }
    Ok(())
}
