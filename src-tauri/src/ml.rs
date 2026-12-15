use anyhow::{anyhow, Context, Result};
use image::{imageops::FilterType, DynamicImage, ImageBuffer, Rgb};
use ndarray::Array;
use ort::session::{Session, SessionInputValue, SessionOutputs};
use ort::value::{Tensor, Value};
use std::path::{Path, PathBuf};

const MODEL_INPUT_SIZE: u32 = 448;

const MODEL_URL: &str =
    "https://huggingface.co/SmilingWolf/wd-vit-tagger-v3/resolve/main/model.onnx";
const TAGS_URL: &str =
    "https://huggingface.co/SmilingWolf/wd-vit-tagger-v3/resolve/main/selected_tags.csv";
const MODEL_NAME: &str = "wd-vit-tagger-v3";

// Bundled-style ONNX Runtime download for Windows x64.
// Must match the version expected by the `ort` crate (rc.10 -> 1.22.x).
#[cfg(target_os = "windows")]
const ORT_RUNTIME_VERSION: &str = "1.22.0";
#[cfg(target_os = "windows")]
const ORT_RUNTIME_URL: &str =
    "https://github.com/microsoft/onnxruntime/releases/download/v1.22.0/onnxruntime-win-x64-1.22.0.zip";
#[cfg(target_os = "windows")]
const ORT_DLL_NAME: &str = "onnxruntime.dll";

const GENERAL_THRESHOLD: f32 = 0.35;
const CHARACTER_THRESHOLD: f32 = 0.85;

#[derive(Debug, Clone)]
pub struct TagDef {
    pub name: String,
    pub category: u32,
}

pub struct TaggerSession {
    session: Session,
    tags: Vec<TagDef>,
    pub model_name: String,
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiTaggerStatus {
    pub installed: bool,
    pub loaded: bool,
    pub model_dir: String,
    pub model_name: String,
}

pub fn model_dir(config_dir: &Path) -> PathBuf {
    config_dir.join("models").join(MODEL_NAME)
}

pub fn runtime_dir(config_dir: &Path) -> PathBuf {
    #[cfg(target_os = "windows")]
    {
        config_dir.join("runtime").join(ORT_RUNTIME_VERSION)
    }
    #[cfg(not(target_os = "windows"))]
    {
        config_dir.join("runtime")
    }
}

#[cfg(target_os = "windows")]
pub fn runtime_dll_path(config_dir: &Path) -> PathBuf {
    runtime_dir(config_dir).join(ORT_DLL_NAME)
}

#[cfg(not(target_os = "windows"))]
pub fn runtime_dll_path(config_dir: &Path) -> PathBuf {
    runtime_dir(config_dir).join("onnxruntime.dll")
}

pub fn is_model_installed(config_dir: &Path) -> bool {
    let dir = model_dir(config_dir);
    dir.join("model.onnx").exists() && dir.join("selected_tags.csv").exists()
}

pub fn is_runtime_installed(config_dir: &Path) -> bool {
    runtime_dll_path(config_dir).exists()
}

pub fn status(config_dir: &Path, loaded: bool) -> AiTaggerStatus {
    let dir = model_dir(config_dir);
    AiTaggerStatus {
        installed: is_model_installed(config_dir) && is_runtime_installed(config_dir),
        loaded,
        model_dir: dir.to_string_lossy().into_owned(),
        model_name: MODEL_NAME.to_string(),
    }
}

/// Download the WD-Tagger v3 ONNX model and tags CSV into the per-app model dir.
/// Caller passes a progress callback that receives (downloaded_bytes, total_bytes).
pub async fn download_model(
    http: &reqwest::Client,
    config_dir: &Path,
    mut on_progress: impl FnMut(&str, u64, Option<u64>),
) -> Result<()> {
    let dir = model_dir(config_dir);
    std::fs::create_dir_all(&dir)?;
    download_to(http, MODEL_URL, &dir.join("model.onnx"), "model.onnx", &mut on_progress).await?;
    download_to(
        http,
        TAGS_URL,
        &dir.join("selected_tags.csv"),
        "selected_tags.csv",
        &mut on_progress,
    )
    .await?;
    download_runtime(http, config_dir, &mut on_progress).await?;
    Ok(())
}

/// Download and extract the official ONNX Runtime onnxruntime.dll into `runtime/`.
#[cfg(target_os = "windows")]
pub async fn download_runtime(
    http: &reqwest::Client,
    config_dir: &Path,
    on_progress: &mut impl FnMut(&str, u64, Option<u64>),
) -> Result<()> {
    let dest = runtime_dll_path(config_dir);
    if dest.exists() {
        on_progress("onnxruntime.dll", 1, Some(1));
        return Ok(());
    }
    std::fs::create_dir_all(runtime_dir(config_dir))?;
    let zip_path = runtime_dir(config_dir).join("ort.zip");
    download_to(http, ORT_RUNTIME_URL, &zip_path, "onnxruntime.zip", on_progress).await?;

    on_progress("onnxruntime.zip 展開中", 0, None);
    let f = std::fs::File::open(&zip_path)?;
    let mut zip = zip::ZipArchive::new(f)?;
    let mut found = false;
    for i in 0..zip.len() {
        let mut entry = zip.by_index(i)?;
        let name = entry.name().to_string();
        if name.ends_with(&format!("/lib/{}", ORT_DLL_NAME)) || name.ends_with(ORT_DLL_NAME) {
            let mut out = std::fs::File::create(&dest)?;
            std::io::copy(&mut entry, &mut out)?;
            found = true;
            break;
        }
    }
    let _ = std::fs::remove_file(&zip_path);
    if !found {
        return Err(anyhow!("onnxruntime.dll not found in archive"));
    }
    on_progress(
        &format!("ONNX Runtime v{} 展開完了", ORT_RUNTIME_VERSION),
        1,
        Some(1),
    );
    Ok(())
}

#[cfg(not(target_os = "windows"))]
pub async fn download_runtime(
    _http: &reqwest::Client,
    _config_dir: &Path,
    _on_progress: &mut impl FnMut(&str, u64, Option<u64>),
) -> Result<()> {
    Ok(())
}

async fn download_to(
    http: &reqwest::Client,
    url: &str,
    dest: &Path,
    label: &str,
    on_progress: &mut impl FnMut(&str, u64, Option<u64>),
) -> Result<()> {
    if dest.exists() {
        on_progress(label, 1, Some(1));
        return Ok(());
    }
    let resp = http.get(url).send().await?.error_for_status()?;
    let total = resp.content_length();
    let mut downloaded: u64 = 0;
    let mut stream = resp.bytes_stream();
    use futures_util::StreamExt;
    let tmp = dest.with_extension("part");
    let mut out = std::fs::File::create(&tmp)?;
    use std::io::Write;
    while let Some(chunk) = stream.next().await {
        let chunk = chunk?;
        out.write_all(&chunk)?;
        downloaded += chunk.len() as u64;
        on_progress(label, downloaded, total);
    }
    out.sync_all()?;
    drop(out);
    std::fs::rename(&tmp, dest)?;
    Ok(())
}

pub fn load_session(config_dir: &Path) -> Result<TaggerSession> {
    let dir = model_dir(config_dir);
    let model_path = dir.join("model.onnx");
    let tags_path = dir.join("selected_tags.csv");
    if !model_path.exists() || !tags_path.exists() {
        return Err(anyhow!("model files not installed"));
    }

    // Point ort's load-dynamic loader at our bundled onnxruntime.dll, ahead of any
    // older system copy (e.g. C:\Windows\System32\onnxruntime.dll).
    let dll_path = runtime_dll_path(config_dir);
    if dll_path.exists() {
        std::env::set_var("ORT_DYLIB_PATH", &dll_path);
    } else {
        return Err(anyhow!(
            "onnxruntime.dll not found at {:?}. Click 'モデルをダウンロード' to install it.",
            dll_path
        ));
    }

    let session = Session::builder()?
        .commit_from_file(&model_path)
        .with_context(|| format!("failed to load ONNX from {:?}", model_path))?;
    let tags = load_tags(&tags_path)?;
    Ok(TaggerSession {
        session,
        tags,
        model_name: MODEL_NAME.to_string(),
    })
}

fn load_tags(path: &Path) -> Result<Vec<TagDef>> {
    let mut rdr = csv::Reader::from_path(path)?;
    let headers = rdr.headers()?.clone();
    let name_idx = headers
        .iter()
        .position(|h| h == "name")
        .ok_or_else(|| anyhow!("tags csv missing 'name' column"))?;
    let cat_idx = headers
        .iter()
        .position(|h| h == "category")
        .ok_or_else(|| anyhow!("tags csv missing 'category' column"))?;
    let mut out = Vec::new();
    for r in rdr.records() {
        let r = r?;
        let name = r.get(name_idx).unwrap_or("").to_string();
        let cat: u32 = r.get(cat_idx).unwrap_or("0").parse().unwrap_or(0);
        out.push(TagDef { name, category: cat });
    }
    Ok(out)
}

/// Pad to square then resize to (size, size). Output is BGR f32 in [0, 255], NHWC.
fn preprocess(img: &DynamicImage, size: u32) -> Vec<f32> {
    let rgb = img.to_rgb8();
    let (w, h) = rgb.dimensions();
    let max = w.max(h);
    let mut padded: ImageBuffer<Rgb<u8>, Vec<u8>> =
        ImageBuffer::from_pixel(max, max, Rgb([255, 255, 255]));
    let dx = (max - w) / 2;
    let dy = (max - h) / 2;
    for (sx, sy, px) in rgb.enumerate_pixels() {
        padded.put_pixel(sx + dx, sy + dy, *px);
    }
    let resized: ImageBuffer<Rgb<u8>, Vec<u8>> =
        image::imageops::resize(&padded, size, size, FilterType::Lanczos3);
    let mut out: Vec<f32> = Vec::with_capacity((size * size * 3) as usize);
    for px in resized.pixels() {
        let [r, g, b] = px.0;
        // BGR ordering
        out.push(b as f32);
        out.push(g as f32);
        out.push(r as f32);
    }
    out
}

impl TaggerSession {
    pub fn tag_image(&mut self, img: &DynamicImage) -> Result<Vec<(String, f32)>> {
        let data = preprocess(img, MODEL_INPUT_SIZE);
        let arr = Array::from_shape_vec(
            (1, MODEL_INPUT_SIZE as usize, MODEL_INPUT_SIZE as usize, 3),
            data,
        )?;
        let input = Tensor::from_array(arr)?;
        let input_name = self
            .session
            .inputs
            .first()
            .ok_or_else(|| anyhow!("model has no inputs"))?
            .name
            .clone();

        let key: std::borrow::Cow<'_, str> = std::borrow::Cow::Owned(input_name);
        let value: Value = input.into_dyn();
        let pair: (std::borrow::Cow<'_, str>, SessionInputValue) =
            (key, SessionInputValue::from(value));
        let outputs: SessionOutputs = self.session.run(vec![pair])?;

        let (_, output_view) = outputs
            .iter()
            .next()
            .ok_or_else(|| anyhow!("no outputs"))?;
        let extract = output_view.try_extract_tensor::<f32>()?;
        let probs: &[f32] = extract.1;

        if probs.len() != self.tags.len() {
            return Err(anyhow!(
                "tag count ({}) doesn't match model output ({})",
                self.tags.len(),
                probs.len()
            ));
        }

        let mut result: Vec<(String, f32)> = Vec::new();
        for (tag, &p) in self.tags.iter().zip(probs.iter()) {
            let threshold = match tag.category {
                4 => CHARACTER_THRESHOLD, // character
                9 => f32::INFINITY,       // rating — skip
                _ => GENERAL_THRESHOLD,   // general / other
            };
            if p >= threshold {
                result.push((tag.name.clone(), p));
            }
        }
        result.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
        Ok(result)
    }
}
