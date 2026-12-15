use anyhow::Result;
use image::{imageops::FilterType, GenericImageView};
use std::path::Path;

pub const THUMB_MAX: u32 = 600;

pub fn generate_thumbnail(src: &Path, dest: &Path) -> Result<(u32, u32)> {
    let img = image::open(src)?;
    let (w, h) = img.dimensions();
    let scale = (THUMB_MAX as f32 / w.max(h) as f32).min(1.0);
    let nw = (w as f32 * scale).round() as u32;
    let nh = (h as f32 * scale).round() as u32;
    let resized = if scale < 1.0 {
        img.resize_exact(nw, nh, FilterType::Lanczos3)
    } else {
        img
    };
    if let Some(parent) = dest.parent() {
        std::fs::create_dir_all(parent).ok();
    }
    resized.to_rgba8().save(dest)?;
    Ok((w, h))
}

pub fn read_dimensions(src: &Path) -> Option<(u32, u32)> {
    image::image_dimensions(src).ok()
}

// ---------- Local thumbnail cache ----------
//
// Thumbnails are read from `<config_dir>/thumbs/<library_id>/<hash16>.webp`.
// A library on a cloud drive (Google Drive streaming, OneDrive on demand)
// fetches each file over the network the first time it is opened, which made
// scrolling stall for ~0.4 s per tile. The copy inside the library
// (`thumb_path` in the DB) is still written, so an older build pointing at the
// same DB keeps working and a lost cache refills from a small file instead of
// the original.

static TMP_SEQ: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

pub fn local_thumb_path(config_dir: &Path, library_id: i64, hash: &str) -> std::path::PathBuf {
    let key = &hash[..hash.len().min(16)];
    config_dir
        .join("thumbs")
        .join(library_id.to_string())
        .join(format!("{}.webp", key))
}

/// Writes through a uniquely named temp file so a concurrent reader never
/// sees half a thumbnail. The temp name keeps `.webp` because `save` picks
/// the encoder from the extension.
fn fill_atomic(dest: &Path, write: impl FnOnce(&Path) -> Result<()>) -> Result<()> {
    if let Some(parent) = dest.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let seq = TMP_SEQ.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let tmp = dest.with_extension(format!("{}-{}.tmp.webp", std::process::id(), seq));
    let res = write(&tmp).and_then(|_| std::fs::rename(&tmp, dest).map_err(Into::into));
    if res.is_err() {
        std::fs::remove_file(&tmp).ok();
    }
    res
}

/// Makes sure the local copy exists: copied from the library's copy when there
/// is one, otherwise rebuilt from the original (images only).
pub fn ensure_local(local: &Path, library_copy: Option<&Path>, original: Option<&Path>) -> Result<()> {
    if local.is_file() {
        return Ok(());
    }
    if let Some(src) = library_copy.filter(|p| p.is_file()) {
        if fill_atomic(local, |tmp| std::fs::copy(src, tmp).map(|_| ()).map_err(Into::into)).is_ok() {
            return Ok(());
        }
    }
    match original {
        Some(orig) => fill_atomic(local, |tmp| generate_thumbnail(orig, tmp).map(|_| ())),
        None => Err(anyhow::anyhow!("no source for thumbnail")),
    }
}

/// Puts freshly made thumbnail bytes in the local cache and in the library.
/// The library copy is best effort.
pub fn store_both(local: &Path, library_copy: &Path, bytes: &[u8]) -> Result<()> {
    fill_atomic(local, |tmp| std::fs::write(tmp, bytes).map_err(Into::into))?;
    if let Some(parent) = library_copy.parent() {
        std::fs::create_dir_all(parent).ok();
    }
    if let Err(e) = std::fs::write(library_copy, bytes) {
        eprintln!("thumb: library copy failed {:?}: {}", library_copy, e);
    }
    Ok(())
}

/// Generates a thumbnail into the local cache, then copies it into the library.
pub fn generate_both(src: &Path, local: &Path, library_copy: &Path) -> Result<()> {
    fill_atomic(local, |tmp| generate_thumbnail(src, tmp).map(|_| ()))?;
    let bytes = std::fs::read(local)?;
    if let Some(parent) = library_copy.parent() {
        std::fs::create_dir_all(parent).ok();
    }
    if let Err(e) = std::fs::write(library_copy, &bytes) {
        eprintln!("thumb: library copy failed {:?}: {}", library_copy, e);
    }
    Ok(())
}
