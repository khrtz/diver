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
