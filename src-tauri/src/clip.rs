//! CLIP image and multilingual text embeddings for semantic search.
//!
//! Inference and preprocessing come from `clip_multilingual_ort`. Diver keeps
//! its own async downloads (for progress in the UI) and the file names it has
//! always used, so models downloaded by earlier versions are reused as is.

use anyhow::{anyhow, Result};
use clip_multilingual_ort::{ClipModel, ClipPaths, EMBED_DIM};
use image::DynamicImage;
use std::path::{Path, PathBuf};

const CLIP_NAME: &str = "clip-vit-base-patch32";

/// Revisions pinned by clip-multilingual-ort.
const VISION_REVISION: &str = "6b7c523703ae26e39be4b03774966f8571c7f523";
const TEXT_REVISION: &str = "58edf8cada9e398793dca955574a48cbb7f18be2";

fn vision_url(file: &str) -> String {
    format!("https://huggingface.co/Xenova/clip-vit-base-patch32/resolve/{VISION_REVISION}/{file}")
}

fn text_url(file: &str) -> String {
    format!(
        "https://huggingface.co/sentence-transformers/clip-ViT-B-32-multilingual-v1/resolve/{TEXT_REVISION}/{file}"
    )
}

pub const MODEL_NAME: &str = CLIP_NAME;

pub fn clip_dir(config_dir: &Path) -> PathBuf {
    config_dir.join("models").join(CLIP_NAME)
}

/// Diver's file names inside [`clip_dir`]. The Dense config is not stored:
/// for this model it is Identity without bias, which is what the library
/// assumes when no config is given.
fn clip_paths(config_dir: &Path) -> ClipPaths {
    let d = clip_dir(config_dir);
    ClipPaths {
        vision_model: d.join("vision_model.onnx"),
        text_model: d.join("text_model_multilingual.onnx"),
        tokenizer: d.join("tokenizer_multilingual.json"),
        dense_weights: d.join("dense.safetensors"),
        dense_config: None,
    }
}

pub fn is_installed(config_dir: &Path) -> bool {
    clip_paths(config_dir).exists()
}

pub struct ClipSession {
    model: ClipModel,
    pub text_output_dim: usize,
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipStatus {
    pub installed: bool,
    pub loaded: bool,
    pub model_dir: String,
    pub model_name: String,
    pub embedded_count: i64,
    pub image_count: i64,
    pub text_output_dim: usize,
    pub text_dim_ok: bool,
}

pub fn text_dim_target() -> usize {
    EMBED_DIM
}

pub fn status(
    config_dir: &Path,
    loaded: bool,
    embedded_count: i64,
    image_count: i64,
    text_output_dim: usize,
) -> ClipStatus {
    ClipStatus {
        installed: is_installed(config_dir) && crate::ml::is_runtime_installed(config_dir),
        loaded,
        model_dir: clip_dir(config_dir).to_string_lossy().into_owned(),
        model_name: CLIP_NAME.to_string(),
        embedded_count,
        image_count,
        text_output_dim,
        text_dim_ok: text_output_dim == EMBED_DIM,
    }
}

pub async fn download_models(
    http: &reqwest::Client,
    config_dir: &Path,
    mut on_progress: impl FnMut(&str, u64, Option<u64>),
) -> Result<()> {
    let paths = clip_paths(config_dir);
    std::fs::create_dir_all(clip_dir(config_dir))?;
    let files = [
        (
            vision_url("onnx/vision_model.onnx"),
            &paths.vision_model,
            "CLIP vision_model.onnx",
            "fd6e1402a588279d1723c7534d4bcba5bc0b14b47dfab0e46f8c47b8270d7d40",
        ),
        (
            text_url("onnx/model.onnx"),
            &paths.text_model,
            "CLIP multilingual text_model.onnx",
            "ca09969eb6e0f36fb1622654d1b47ac2025f576794f48b249a50b78d4b70373f",
        ),
        (
            text_url("tokenizer.json"),
            &paths.tokenizer,
            "tokenizer.json (multilingual)",
            "5b4e1a8171c81dfd666ae40265b9530c6e0b3d53923fe8ac493dcc84229adf81",
        ),
        (
            text_url("2_Dense/model.safetensors"),
            &paths.dense_weights,
            "dense projection (768→512)",
            "d12568dc7300970a4d3dbb49068ad16cd89b99840b74b026f8e48071e9414f74",
        ),
    ];
    // SHA-256 of each file at the pinned revisions.
    for (url, dest, label, sha) in files {
        crate::ml::download_to(http, &url, dest, label, Some(sha), &mut on_progress).await?;
    }
    crate::ml::download_runtime(http, config_dir, &mut on_progress).await?;
    Ok(())
}

pub fn load_session(config_dir: &Path) -> Result<ClipSession> {
    let paths = clip_paths(config_dir);
    if !paths.exists() {
        return Err(anyhow!("CLIP model files not installed"));
    }
    crate::ml::ensure_runtime(config_dir)?;
    let mut model = ClipModel::load(&paths).map_err(|e| anyhow!("loading CLIP: {}", e))?;
    // Probe once so a broken text tower shows up in the status, not as a
    // failed search later.
    let text_output_dim = model.encode_text("hello").map(|v| v.len()).unwrap_or(0);
    eprintln!(
        "[clip] text encoder output dim = {} (expected {})",
        text_output_dim, EMBED_DIM
    );
    Ok(ClipSession {
        model,
        text_output_dim,
    })
}

impl ClipSession {
    /// 512-d, L2-normalized image embedding.
    pub fn encode_image(&mut self, img: &DynamicImage) -> Result<Vec<f32>> {
        self.model.encode_image(img).map_err(|e| anyhow!("{}", e))
    }

    /// 512-d, L2-normalized text embedding in the same space as images.
    pub fn encode_text(&mut self, text: &str) -> Result<Vec<f32>> {
        self.model.encode_text(text).map_err(|e| anyhow!("{}", e))
    }
}

pub fn embedding_to_bytes(emb: &[f32]) -> Vec<u8> {
    clip_multilingual_ort::embed::to_le_bytes(emb)
}

pub fn bytes_to_embedding(bytes: &[u8]) -> Vec<f32> {
    clip_multilingual_ort::embed::from_le_bytes(bytes)
}

/// Dot product of two unit vectors. Unlike `embed::cosine` this does not
/// panic when a stored embedding has the wrong length; it just scores low.
pub fn cosine_similarity(a: &[f32], b: &[f32]) -> f32 {
    a.iter().zip(b.iter()).map(|(x, y)| x * y).sum()
}
