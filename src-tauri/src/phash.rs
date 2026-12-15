//! 64-bit perceptual hash for near-duplicate detection, from
//! `clip_multilingual_ort::phash`.
//!
//! The database stores hashes as SQLite INTEGER (i64). The library works in
//! u64; the conversions below keep every bit, so hashes written by earlier
//! Diver versions compare equal to new ones.

use anyhow::Result;
use clip_multilingual_ort::phash as lib;
use std::path::Path;

pub fn phash_of_file(path: &Path) -> Result<i64> {
    let img = image::open(path)?;
    Ok(phash_of_image(&img))
}

pub fn phash_of_image(img: &image::DynamicImage) -> i64 {
    lib::phash(img) as i64
}

/// Groups item ids whose hashes are within `threshold` bits (single link).
/// Only groups of two or more are returned.
pub fn cluster_duplicates(hashes: &[(i64, i64)], threshold: u32) -> Vec<Vec<i64>> {
    let items: Vec<(i64, u64)> = hashes.iter().map(|&(id, h)| (id, h as u64)).collect();
    lib::cluster_duplicates(&items, threshold)
}
