use anyhow::{anyhow, Context, Result};
use image::{imageops::FilterType, DynamicImage};
use ndarray::Array;
use ort::session::{Session, SessionInputValue, SessionOutputs};
use ort::value::{Tensor, Value};
use std::path::{Path, PathBuf};
use tokenizers::Tokenizer;

const CLIP_NAME: &str = "clip-vit-base-patch32";

// Vision: original OpenAI CLIP via Xenova's ONNX export.
const VISION_MODEL_URL: &str =
    "https://huggingface.co/Xenova/clip-vit-base-patch32/resolve/main/onnx/vision_model.onnx";

// Text: multilingual SBERT model that distills CLIP text into the same 512-d space
// (DistilBERT multilingual + dense projection). 50+ languages including Japanese.
const TEXT_MODEL_URL: &str =
    "https://huggingface.co/sentence-transformers/clip-ViT-B-32-multilingual-v1/resolve/main/onnx/model.onnx";
const TOKENIZER_URL: &str =
    "https://huggingface.co/sentence-transformers/clip-ViT-B-32-multilingual-v1/resolve/main/tokenizer.json";
const DENSE_WEIGHTS_URL: &str =
    "https://huggingface.co/sentence-transformers/clip-ViT-B-32-multilingual-v1/resolve/main/2_Dense/model.safetensors";
// Some older mirrors only ship pytorch_model.bin (pickle); we try .safetensors first.
const DENSE_WEIGHTS_URL_ALT: &str =
    "https://huggingface.co/sentence-transformers/clip-ViT-B-32-multilingual-v1/resolve/main/2_Dense/pytorch_model.safetensors";

const VISION_INPUT_SIZE: u32 = 224;
const EMBED_DIM: usize = 512;
const MAX_TEXT_LEN: usize = 128;

// ImageNet style normalization for CLIP
const CLIP_MEAN: [f32; 3] = [0.48145466, 0.4578275, 0.40821073];
const CLIP_STD: [f32; 3] = [0.26862954, 0.26130258, 0.27577711];

pub const MODEL_NAME: &str = CLIP_NAME;

pub fn clip_dir(config_dir: &Path) -> PathBuf {
    config_dir.join("models").join(CLIP_NAME)
}

pub fn is_installed(config_dir: &Path) -> bool {
    let d = clip_dir(config_dir);
    d.join("text_model_multilingual.onnx").exists()
        && d.join("vision_model.onnx").exists()
        && d.join("tokenizer_multilingual.json").exists()
        && d.join("dense.safetensors").exists()
}

pub struct ClipSession {
    text: Session,
    vision: Session,
    tokenizer: Tokenizer,
    text_input_name: String,
    vision_input_name: String,
    pub text_output_dim: usize,
    dense: Option<DenseLayer>,
}

struct DenseLayer {
    weight: Vec<f32>,
    bias: Vec<f32>,
    in_features: usize,
    out_features: usize,
}

impl DenseLayer {
    fn forward(&self, input: &[f32]) -> Vec<f32> {
        // y = tanh(input @ W^T + b)
        debug_assert_eq!(input.len(), self.in_features);
        let mut out = vec![0.0f32; self.out_features];
        for o in 0..self.out_features {
            let mut sum = self.bias[o];
            let row = &self.weight[o * self.in_features..(o + 1) * self.in_features];
            for i in 0..self.in_features {
                sum += row[i] * input[i];
            }
            out[o] = sum.tanh();
        }
        out
    }
}

fn load_dense(path: &Path) -> Result<DenseLayer> {
    let data = std::fs::read(path).with_context(|| format!("read {:?}", path))?;
    let st = safetensors::SafeTensors::deserialize(&data)
        .map_err(|e| anyhow!("safetensors parse: {}", e))?;
    // Find the 2D weight tensor and the 1D bias tensor — names differ across exports
    // (e.g., "linear.weight"/"linear.bias" or just "weight"/"bias").
    let mut weight: Option<(Vec<usize>, Vec<f32>)> = None;
    let mut bias: Option<Vec<f32>> = None;
    for (name, view) in st.tensors() {
        let shape: Vec<usize> = view.shape().to_vec();
        let raw = view.data();
        if view.dtype() != safetensors::Dtype::F32 {
            return Err(anyhow!("dense tensor {} is not f32", name));
        }
        let n = raw.len() / 4;
        let mut floats = Vec::with_capacity(n);
        for c in raw.chunks_exact(4) {
            floats.push(f32::from_le_bytes([c[0], c[1], c[2], c[3]]));
        }
        if shape.len() == 2 && weight.is_none() {
            weight = Some((shape, floats));
        } else if shape.len() == 1 && bias.is_none() {
            bias = Some(floats);
        }
    }
    let (wshape, wdata) = weight.ok_or_else(|| anyhow!("no 2D weight tensor in dense"))?;
    let bdata = bias.ok_or_else(|| anyhow!("no 1D bias tensor in dense"))?;
    let out_features = wshape[0];
    let in_features = wshape[1];
    if bdata.len() != out_features {
        return Err(anyhow!(
            "bias size {} != out_features {}",
            bdata.len(),
            out_features
        ));
    }
    Ok(DenseLayer {
        weight: wdata,
        bias: bdata,
        in_features,
        out_features,
    })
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
    let dir = clip_dir(config_dir);
    std::fs::create_dir_all(&dir)?;
    download_to(
        http,
        VISION_MODEL_URL,
        &dir.join("vision_model.onnx"),
        "CLIP vision_model.onnx",
        &mut on_progress,
    )
    .await?;
    download_to(
        http,
        TEXT_MODEL_URL,
        &dir.join("text_model_multilingual.onnx"),
        "CLIP multilingual text_model.onnx",
        &mut on_progress,
    )
    .await?;
    download_to(
        http,
        TOKENIZER_URL,
        &dir.join("tokenizer_multilingual.json"),
        "tokenizer.json (multilingual)",
        &mut on_progress,
    )
    .await?;
    // Dense projection layer (768 -> 512), required to align the multilingual
    // text encoder output with the CLIP image space.
    let dense_dest = dir.join("dense.safetensors");
    if !dense_dest.exists() {
        if download_to(
            http,
            DENSE_WEIGHTS_URL,
            &dense_dest,
            "dense projection (768→512)",
            &mut on_progress,
        )
        .await
        .is_err()
        {
            download_to(
                http,
                DENSE_WEIGHTS_URL_ALT,
                &dense_dest,
                "dense projection (alt)",
                &mut on_progress,
            )
            .await?;
        }
    }
    crate::ml::download_runtime(http, config_dir, &mut on_progress).await?;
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

pub fn load_session(config_dir: &Path) -> Result<ClipSession> {
    let dir = clip_dir(config_dir);
    let text_path = dir.join("text_model_multilingual.onnx");
    let vision_path = dir.join("vision_model.onnx");
    let tok_path = dir.join("tokenizer_multilingual.json");

    if !text_path.exists() || !vision_path.exists() || !tok_path.exists() {
        return Err(anyhow!("CLIP model files not installed"));
    }

    let dll_path = crate::ml::runtime_dll_path(config_dir);
    if dll_path.exists() {
        std::env::set_var("ORT_DYLIB_PATH", &dll_path);
    } else {
        return Err(anyhow!(
            "onnxruntime.dll not found. Run AI 'モデルをダウンロード' first."
        ));
    }

    let text = Session::builder()?
        .commit_from_file(&text_path)
        .with_context(|| format!("loading {:?}", text_path))?;
    let vision = Session::builder()?
        .commit_from_file(&vision_path)
        .with_context(|| format!("loading {:?}", vision_path))?;
    let tokenizer = Tokenizer::from_file(&tok_path)
        .map_err(|e| anyhow!("loading tokenizer: {}", e))?;

    let text_input_name = text
        .inputs
        .first()
        .ok_or_else(|| anyhow!("text model has no inputs"))?
        .name
        .clone();
    let vision_input_name = vision
        .inputs
        .first()
        .ok_or_else(|| anyhow!("vision model has no inputs"))?
        .name
        .clone();

    let dense_path = dir.join("dense.safetensors");
    let dense = if dense_path.exists() {
        match load_dense(&dense_path) {
            Ok(d) => {
                eprintln!(
                    "[clip] dense projection loaded: {} -> {}",
                    d.in_features, d.out_features
                );
                Some(d)
            }
            Err(e) => {
                eprintln!("[clip] dense projection load failed: {}", e);
                None
            }
        }
    } else {
        None
    };

    let mut sess = ClipSession {
        text,
        vision,
        tokenizer,
        text_input_name,
        vision_input_name,
        text_output_dim: 0,
        dense,
    };
    // Probe the output dimension once on load so we can surface mismatches
    // without each search call failing silently.
    sess.text_output_dim = sess.probe_text_dim().unwrap_or(0);
    eprintln!(
        "[clip] text encoder output dim = {} (expected {})",
        sess.text_output_dim, EMBED_DIM
    );
    Ok(sess)
}

/// CLIP standard preprocessing: center-crop after resizing the short side to 224,
/// normalize with CLIP_MEAN/STD, output NCHW float32.
fn preprocess_image(img: &DynamicImage) -> Vec<f32> {
    let rgb = img.to_rgb8();
    let (w, h) = rgb.dimensions();
    // Resize so the shorter side is VISION_INPUT_SIZE
    let scale = VISION_INPUT_SIZE as f32 / w.min(h) as f32;
    let new_w = (w as f32 * scale).round() as u32;
    let new_h = (h as f32 * scale).round() as u32;
    let resized =
        image::imageops::resize(&rgb, new_w, new_h, FilterType::CatmullRom);
    // Center crop to VISION_INPUT_SIZE x VISION_INPUT_SIZE
    let cx = (new_w - VISION_INPUT_SIZE) / 2;
    let cy = (new_h - VISION_INPUT_SIZE) / 2;
    let cropped = image::imageops::crop_imm(&resized, cx, cy, VISION_INPUT_SIZE, VISION_INPUT_SIZE)
        .to_image();

    let n = (VISION_INPUT_SIZE * VISION_INPUT_SIZE) as usize;
    let mut out = vec![0.0f32; n * 3];
    // Output order is NCHW: channel-first, so all R, then all G, then all B.
    for (i, px) in cropped.pixels().enumerate() {
        let [r, g, b] = px.0;
        out[i] = (r as f32 / 255.0 - CLIP_MEAN[0]) / CLIP_STD[0];
        out[n + i] = (g as f32 / 255.0 - CLIP_MEAN[1]) / CLIP_STD[1];
        out[2 * n + i] = (b as f32 / 255.0 - CLIP_MEAN[2]) / CLIP_STD[2];
    }
    out
}

fn l2_normalize(v: &mut [f32]) {
    let s: f32 = v.iter().map(|x| x * x).sum::<f32>().sqrt().max(1e-12);
    for x in v.iter_mut() {
        *x /= s;
    }
}

impl ClipSession {
    /// Run the text encoder once on a trivial query to discover the model's
    /// actual output dimensionality. Used at load to detect models whose ONNX
    /// export only includes the transformer (e.g., 768-d DistilBERT) without
    /// the CLIP-aligned projection layer (which would yield 512).
    fn probe_text_dim(&mut self) -> Result<usize> {
        let raw = self.encode_text_raw("hello")?;
        if raw.len() == EMBED_DIM {
            return Ok(raw.len());
        }
        if let Some(dense) = self.dense.as_ref() {
            if raw.len() == dense.in_features {
                return Ok(dense.out_features);
            }
        }
        Ok(raw.len())
    }

    fn encode_text_raw(&mut self, text: &str) -> Result<Vec<f32>> {
        let encoding = self
            .tokenizer
            .encode(text, true)
            .map_err(|e| anyhow!("tokenize: {}", e))?;
        let mut ids: Vec<i64> = encoding.get_ids().iter().map(|&x| x as i64).collect();
        let mut attn: Vec<i64> = encoding
            .get_attention_mask()
            .iter()
            .map(|&x| x as i64)
            .collect();
        if ids.len() > MAX_TEXT_LEN {
            ids.truncate(MAX_TEXT_LEN);
            attn.truncate(MAX_TEXT_LEN);
        } else {
            ids.resize(MAX_TEXT_LEN, 0);
            attn.resize(MAX_TEXT_LEN, 0);
        }
        let input_names: Vec<String> = self
            .text
            .inputs
            .iter()
            .map(|i| i.name.clone())
            .collect();
        let ids_arr = Array::from_shape_vec((1usize, MAX_TEXT_LEN), ids)?;
        let attn_arr = Array::from_shape_vec((1usize, MAX_TEXT_LEN), attn.clone())?;
        let mut ids_t: Option<Tensor<i64>> = Some(Tensor::from_array(ids_arr)?);
        let mut attn_t: Option<Tensor<i64>> = Some(Tensor::from_array(attn_arr)?);
        let mut inputs: Vec<(std::borrow::Cow<'_, str>, SessionInputValue)> = Vec::new();
        for name in &input_names {
            let key: std::borrow::Cow<'_, str> = std::borrow::Cow::Owned(name.clone());
            if name.contains("attention_mask") {
                let t = attn_t.take().ok_or_else(|| anyhow!("attention_mask twice"))?;
                inputs.push((key, SessionInputValue::from(t.into_dyn())));
            } else if name.contains("input_ids") {
                let t = ids_t.take().ok_or_else(|| anyhow!("input_ids twice"))?;
                inputs.push((key, SessionInputValue::from(t.into_dyn())));
            } else if name.contains("token_type_ids") {
                let zeros: Vec<i64> = vec![0; MAX_TEXT_LEN];
                let arr = Array::from_shape_vec((1usize, MAX_TEXT_LEN), zeros)?;
                let t = Tensor::from_array(arr)?;
                inputs.push((key, SessionInputValue::from(t.into_dyn())));
            }
        }
        let outputs: SessionOutputs = self.text.run(inputs)?;
        let (_, output_view) = outputs
            .iter()
            .next()
            .ok_or_else(|| anyhow!("no outputs"))?;
        let extract = output_view.try_extract_tensor::<f32>()?;
        let shape = extract.0;
        let data = extract.1;

        // Mean-pool if token-level
        let pooled = if shape.len() == 2 {
            data.to_vec()
        } else if shape.len() == 3 {
            let seq = shape[1] as usize;
            let dim = shape[2] as usize;
            let mut p = vec![0.0f32; dim];
            let mut c = 0.0f32;
            for t in 0..seq {
                let m = attn.get(t).copied().unwrap_or(0) as f32;
                if m == 0.0 {
                    continue;
                }
                for d in 0..dim {
                    p[d] += data[t * dim + d];
                }
                c += 1.0;
            }
            if c > 0.0 {
                for v in p.iter_mut() {
                    *v /= c;
                }
            }
            p
        } else {
            return Err(anyhow!("unexpected text output shape {:?}", shape));
        };
        Ok(pooled)
    }

    pub fn encode_image(&mut self, img: &DynamicImage) -> Result<Vec<f32>> {
        let data = preprocess_image(img);
        let arr = Array::from_shape_vec(
            (
                1usize,
                3usize,
                VISION_INPUT_SIZE as usize,
                VISION_INPUT_SIZE as usize,
            ),
            data,
        )?;
        let input = Tensor::from_array(arr)?;
        let value: Value = input.into_dyn();
        let key: std::borrow::Cow<'_, str> =
            std::borrow::Cow::Owned(self.vision_input_name.clone());
        let outputs: SessionOutputs = self
            .vision
            .run(vec![(key, SessionInputValue::from(value))])?;
        let (_, output_view) = outputs
            .iter()
            .next()
            .ok_or_else(|| anyhow!("no outputs"))?;
        let extract = output_view.try_extract_tensor::<f32>()?;
        let mut emb = extract.1.to_vec();
        if emb.len() < EMBED_DIM {
            return Err(anyhow!(
                "vision output has {} values, expected at least {}",
                emb.len(),
                EMBED_DIM
            ));
        }
        emb.truncate(EMBED_DIM);
        l2_normalize(&mut emb);
        Ok(emb)
    }

    pub fn encode_text(&mut self, text: &str) -> Result<Vec<f32>> {
        let raw = self.encode_text_raw(text)?;
        let mut emb = if raw.len() == EMBED_DIM {
            raw
        } else if let Some(dense) = self.dense.as_ref() {
            if raw.len() != dense.in_features {
                return Err(anyhow!(
                    "raw text dim {} doesn't match dense in_features {}",
                    raw.len(),
                    dense.in_features
                ));
            }
            dense.forward(&raw)
        } else {
            return Err(anyhow!(
                "テキスト出力は {}d、CLIP 画像空間は {}d、しかも投影層が見つかりません",
                raw.len(),
                EMBED_DIM
            ));
        };
        if emb.len() != EMBED_DIM {
            return Err(anyhow!(
                "after dense, dim is {} (expected {})",
                emb.len(),
                EMBED_DIM
            ));
        }
        l2_normalize(&mut emb);
        Ok(emb)
    }
}

pub fn embedding_to_bytes(emb: &[f32]) -> Vec<u8> {
    let mut bytes = Vec::with_capacity(emb.len() * 4);
    for f in emb {
        bytes.extend_from_slice(&f.to_le_bytes());
    }
    bytes
}

pub fn bytes_to_embedding(bytes: &[u8]) -> Vec<f32> {
    let mut out = Vec::with_capacity(bytes.len() / 4);
    for chunk in bytes.chunks_exact(4) {
        out.push(f32::from_le_bytes([chunk[0], chunk[1], chunk[2], chunk[3]]));
    }
    out
}

pub fn cosine_similarity(a: &[f32], b: &[f32]) -> f32 {
    a.iter().zip(b.iter()).map(|(x, y)| x * y).sum()
}
