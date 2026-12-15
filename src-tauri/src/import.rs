use anyhow::{anyhow, Result};
use chrono::Datelike;
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};

use crate::db;
use crate::phash;
use crate::state::AppState;
use crate::thumb;

pub struct ImportResult {
    pub item_id: i64,
    pub deduped: bool,
    pub library_id: i64,
}

pub fn detect_kind_and_mime(bytes: &[u8], filename_hint: Option<&str>) -> (String, String) {
    if let Some(kind) = infer::get(bytes) {
        let mime = kind.mime_type().to_string();
        let kind_str = if mime.starts_with("video/") {
            "video".to_string()
        } else if mime == "image/gif" {
            "gif".to_string()
        } else if mime.starts_with("image/") {
            "image".to_string()
        } else {
            "other".to_string()
        };
        return (kind_str, mime);
    }
    if let Some(name) = filename_hint {
        let mime = mime_guess::from_path(name).first_or_octet_stream().to_string();
        let kind_str = if mime.starts_with("video/") {
            "video"
        } else if mime == "image/gif" {
            "gif"
        } else if mime.starts_with("image/") {
            "image"
        } else {
            "other"
        };
        return (kind_str.to_string(), mime);
    }
    ("other".to_string(), "application/octet-stream".to_string())
}

pub fn ext_for_mime(mime: &str) -> &'static str {
    match mime {
        "image/jpeg" => "jpg",
        "image/png" => "png",
        "image/webp" => "webp",
        "image/gif" => "gif",
        "image/avif" => "avif",
        "image/bmp" => "bmp",
        "video/mp4" => "mp4",
        "video/webm" => "webm",
        "video/quicktime" => "mov",
        _ => "bin",
    }
}

pub fn hash_bytes(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    hex::encode(hasher.finalize())
}

#[allow(clippy::too_many_arguments)]
pub fn ingest_bytes(
    state: &AppState,
    library_id: i64,
    bytes: &[u8],
    filename_hint: Option<&str>,
    source_url: Option<&str>,
    source_site: Option<&str>,
    source_title: Option<&str>,
    source_author: Option<&str>,
) -> Result<ImportResult> {
    let root = state.library_root(library_id)?;
    let hash = hash_bytes(bytes);

    // Dedupe pass — but ignore items in the trash. Re-importing a
    // previously-trashed file should bring it back, not silently no-op.
    if let Some((id, trashed)) = db::find_item_by_hash_with_trash(&state.pool, &hash)? {
        if trashed {
            db::restore_item(&state.pool, id)?;
            return Ok(ImportResult {
                item_id: id,
                deduped: false,
                library_id,
            });
        }
        return Ok(ImportResult {
            item_id: id,
            deduped: true,
            library_id,
        });
    }

    let (kind, mime) = detect_kind_and_mime(bytes, filename_hint);
    let ext = ext_for_mime(&mime);

    let now = chrono::Utc::now();
    let rel_dir = format!("images/{:04}/{:02}", now.year(), now.month());
    let abs_dir = root.join(&rel_dir);
    std::fs::create_dir_all(&abs_dir)?;

    let rel_file = format!("{}/{}.{}", rel_dir, &hash[..16], ext);
    let abs_file = root.join(&rel_file);
    std::fs::write(&abs_file, bytes)?;

    let mut width = None;
    let mut height = None;
    let mut thumb_rel: Option<String> = None;

    if kind == "image" || kind == "gif" {
        if let Some((w, h)) = thumb::read_dimensions(&abs_file) {
            width = Some(w as i64);
            height = Some(h as i64);
        }
        let trel = format!("thumbs/{}.webp", &hash[..16]);
        let local = thumb::local_thumb_path(&state.config_dir, library_id, &hash);
        if thumb::generate_both(&abs_file, &local, &root.join(&trel)).is_ok() {
            thumb_rel = Some(trel);
        }
    }

    let id = db::insert_item(
        &state.pool,
        Some(library_id),
        &hash,
        &rel_file,
        thumb_rel.as_deref(),
        &mime,
        &kind,
        width,
        height,
        bytes.len() as i64,
        source_url,
        source_site,
        source_title,
        source_author,
    )?;
    if kind == "image" || kind == "gif" {
        if let Ok(h) = phash::phash_of_file(&abs_file) {
            let _ = db::set_item_phash(&state.pool, id, h);
        }
    }
    Ok(ImportResult {
        item_id: id,
        deduped: false,
        library_id,
    })
}

pub fn ingest_local_path(state: &AppState, library_id: i64, src: &Path) -> Result<ImportResult> {
    let bytes = std::fs::read(src)?;
    let name = src
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("unknown");
    ingest_bytes(state, library_id, &bytes, Some(name), None, Some("local"), Some(name), None)
}

/// Index a file that lives **inside the library root** without copying it.
/// `file_path` in the DB will be the path relative to the library root, so
/// users keep their existing folder layout intact.
pub fn ingest_in_place(
    state: &AppState,
    library_id: i64,
    abs_path: &Path,
) -> Result<ImportResult> {
    let root = state.library_root(library_id)?;
    let rel = abs_path
        .strip_prefix(&root)
        .map_err(|_| anyhow!("path is not inside the library root"))?;
    let rel_str = rel.to_string_lossy().replace('\\', "/");

    let bytes = std::fs::read(abs_path)?;
    let hash = hash_bytes(&bytes);

    // Re-import of a trashed file restores it instead of being treated as
    // a duplicate. Same rule as ingest_bytes above.
    if let Some((id, trashed)) = db::find_item_by_hash_with_trash(&state.pool, &hash)? {
        if trashed {
            db::restore_item(&state.pool, id)?;
            return Ok(ImportResult {
                item_id: id,
                deduped: false,
                library_id,
            });
        }
        return Ok(ImportResult {
            item_id: id,
            deduped: true,
            library_id,
        });
    }

    let filename = abs_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("unknown");
    let (kind, mime) = detect_kind_and_mime(&bytes, Some(filename));

    let mut width = None;
    let mut height = None;
    let mut thumb_rel: Option<String> = None;

    if kind == "image" || kind == "gif" {
        if let Some((w, h)) = thumb::read_dimensions(abs_path) {
            width = Some(w as i64);
            height = Some(h as i64);
        }
        let trel = format!(".imagebox/thumbs/{}.webp", &hash[..16]);
        let local = thumb::local_thumb_path(&state.config_dir, library_id, &hash);
        if thumb::generate_both(abs_path, &local, &root.join(&trel)).is_ok() {
            thumb_rel = Some(trel);
        }
    }

    let id = db::insert_item(
        &state.pool,
        Some(library_id),
        &hash,
        &rel_str,
        thumb_rel.as_deref(),
        &mime,
        &kind,
        width,
        height,
        bytes.len() as i64,
        None,
        Some("local"),
        Some(filename),
        None,
    )?;
    if kind == "image" || kind == "gif" {
        if let Ok(h) = phash::phash_of_file(abs_path) {
            let _ = db::set_item_phash(&state.pool, id, h);
        }
    }
    Ok(ImportResult {
        item_id: id,
        deduped: false,
        library_id,
    })
}

pub fn walk_media_files(root: &Path) -> Vec<PathBuf> {
    let mut out = Vec::new();
    walk_media_inner(root, &mut out);
    out
}

fn walk_media_inner(p: &Path, out: &mut Vec<PathBuf>) {
    let rd = match std::fs::read_dir(p) {
        Ok(r) => r,
        Err(_) => return,
    };
    for e in rd.flatten() {
        let path = e.path();
        let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
        // Skip dotfiles and our own working folders to avoid re-indexing thumbnails / db artifacts.
        if name.starts_with('.') || name == "node_modules" || name == "Thumbs.db" {
            continue;
        }
        if path.is_dir() {
            walk_media_inner(&path, out);
        } else if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
            let ext = ext.to_lowercase();
            if matches!(
                ext.as_str(),
                "jpg" | "jpeg"
                    | "png"
                    | "gif"
                    | "webp"
                    | "avif"
                    | "bmp"
                    | "mp4"
                    | "webm"
                    | "mov"
            ) {
                out.push(path);
            }
        }
    }
}

pub fn resolve_item_abs(state: &AppState, item_id: i64, kind: &str) -> Result<PathBuf> {
    let item = db::get_item(&state.pool, item_id)?
        .ok_or_else(|| anyhow!("item {} not found", item_id))?;
    let lib_id = item
        .library_id
        .or_else(|| state.active_library_id().ok())
        .ok_or_else(|| anyhow!("item has no library and no active library set"))?;
    let root = state.library_root(lib_id)?;
    let file = root.join(&item.file_path);
    if !file.starts_with(&root) {
        return Err(anyhow!("path escape"));
    }
    let thumb_rel = match (kind, item.thumb_path.as_deref()) {
        ("thumb", Some(rel)) => rel,
        _ => return Ok(file),
    };
    let library_copy = root.join(thumb_rel);
    if !library_copy.starts_with(&root) {
        return Err(anyhow!("path escape"));
    }
    let local = thumb::local_thumb_path(&state.config_dir, lib_id, &item.hash);
    let original = (item.kind == "image" || item.kind == "gif").then_some(file.as_path());
    match thumb::ensure_local(&local, Some(&library_copy), original) {
        Ok(()) => Ok(local),
        Err(_) => Ok(library_copy),
    }
}

/// Fills the local thumbnail cache for every item of every library that does
/// not have one yet. Runs once in the background at startup so the first
/// scroll after switching to the cache does not wait on the cloud drive.
pub fn warm_thumb_cache(state: &AppState) -> Result<(usize, usize)> {
    let libs: Vec<(i64, PathBuf)> = state
        .libraries
        .read()
        .iter()
        .map(|l| (l.id, PathBuf::from(&l.root_path)))
        .collect();
    let mut filled = 0;
    let mut failed = 0;
    for (lib_id, root) in libs {
        let rows = db::thumb_rows_for_library(&state.pool, lib_id)?;
        for (hash, thumb_rel) in rows {
            let local = thumb::local_thumb_path(&state.config_dir, lib_id, &hash);
            if local.is_file() {
                continue;
            }
            let library_copy = root.join(&thumb_rel);
            if !library_copy.starts_with(&root) {
                continue;
            }
            match thumb::ensure_local(&local, Some(&library_copy), None) {
                Ok(()) => filled += 1,
                Err(_) => failed += 1,
            }
        }
    }
    Ok((filled, failed))
}

pub fn resolve_in_active(state: &AppState, rel: &str) -> Result<PathBuf> {
    let root = state.active_root()?;
    let p = root.join(rel);
    if !p.starts_with(&root) {
        return Err(anyhow!("path escape"));
    }
    Ok(p)
}
