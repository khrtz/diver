//! 64-bit perceptual hash for near-duplicate detection.
//!
//! Pipeline: resize to 32×32 grayscale → DCT-II per row, then per column →
//! take the top-left 8×8 block (low-frequency components) → drop DC term →
//! threshold each remaining 63 cell against the median, packing bits into
//! a u64. Hamming distance between two hashes ≈ how visually different
//! they are; small distances (≤ 8 or so) catch dupes, crops, recompresses.

use anyhow::Result;
use image::imageops::FilterType;
use std::path::Path;

const SIZE: usize = 32;
const HASH_SIZE: usize = 8;

pub fn phash_of_file(path: &Path) -> Result<i64> {
    let img = image::open(path)?;
    Ok(phash_of_image(&img))
}

pub fn phash_of_image(img: &image::DynamicImage) -> i64 {
    let small = img
        .resize_exact(SIZE as u32, SIZE as u32, FilterType::Lanczos3)
        .to_luma8();

    let mut grid = [[0f64; SIZE]; SIZE];
    for (x, y, p) in small.enumerate_pixels() {
        grid[y as usize][x as usize] = p[0] as f64;
    }

    // DCT-II row-by-row
    let mut row_dct = [[0f64; SIZE]; SIZE];
    for y in 0..SIZE {
        for u in 0..HASH_SIZE {
            let mut s = 0f64;
            for x in 0..SIZE {
                s += grid[y][x]
                    * ((std::f64::consts::PI * (2.0 * x as f64 + 1.0) * u as f64)
                        / (2.0 * SIZE as f64))
                        .cos();
            }
            row_dct[y][u] = s;
        }
    }
    // DCT-II column-by-column on the partial row results
    let mut block = [[0f64; HASH_SIZE]; HASH_SIZE];
    for u in 0..HASH_SIZE {
        for v in 0..HASH_SIZE {
            let mut s = 0f64;
            for y in 0..SIZE {
                s += row_dct[y][u]
                    * ((std::f64::consts::PI * (2.0 * y as f64 + 1.0) * v as f64)
                        / (2.0 * SIZE as f64))
                        .cos();
            }
            block[v][u] = s;
        }
    }

    // Median of the 63 non-DC cells.
    let mut vals: Vec<f64> = Vec::with_capacity(HASH_SIZE * HASH_SIZE - 1);
    for v in 0..HASH_SIZE {
        for u in 0..HASH_SIZE {
            if u == 0 && v == 0 {
                continue;
            }
            vals.push(block[v][u]);
        }
    }
    vals.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    let median = vals[vals.len() / 2];

    let mut bits: u64 = 0;
    let mut idx = 0;
    for v in 0..HASH_SIZE {
        for u in 0..HASH_SIZE {
            if u == 0 && v == 0 {
                continue;
            }
            if block[v][u] > median {
                bits |= 1u64 << idx;
            }
            idx += 1;
        }
    }
    bits as i64
}

#[inline]
pub fn hamming_distance(a: i64, b: i64) -> u32 {
    ((a as u64) ^ (b as u64)).count_ones()
}

/// Group items into clusters where every pair within the cluster has
/// Hamming distance ≤ `threshold`. Single-link clustering: O(n²) but fine
/// up to tens of thousands of items.
pub fn cluster_duplicates(hashes: &[(i64, i64)], threshold: u32) -> Vec<Vec<i64>> {
    let n = hashes.len();
    let mut parent: Vec<usize> = (0..n).collect();

    fn find(parent: &mut [usize], x: usize) -> usize {
        let mut r = x;
        while parent[r] != r {
            parent[r] = parent[parent[r]];
            r = parent[r];
        }
        r
    }

    for i in 0..n {
        for j in (i + 1)..n {
            if hamming_distance(hashes[i].1, hashes[j].1) <= threshold {
                let a = find(&mut parent, i);
                let b = find(&mut parent, j);
                if a != b {
                    parent[a] = b;
                }
            }
        }
    }

    let mut groups: std::collections::HashMap<usize, Vec<i64>> = Default::default();
    for i in 0..n {
        let r = find(&mut parent, i);
        groups.entry(r).or_default().push(hashes[i].0);
    }
    groups
        .into_values()
        .filter(|g| g.len() > 1)
        .collect()
}
