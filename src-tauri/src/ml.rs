//! WD-Tagger v3 and the ONNX Runtime it runs on.
//!
//! Inference and preprocessing come from `clip_multilingual_ort::tagger`.
//! Diver keeps its own async downloads so the UI can show progress, and its
//! own file layout under `config_dir`, so existing installs keep their models.

use anyhow::{anyhow, Result};
use clip_multilingual_ort::tagger::{Tagger, TaggerPaths};
use image::DynamicImage;
use std::path::{Path, PathBuf};

const MODEL_NAME: &str = "wd-vit-tagger-v3";

/// `SmilingWolf/wd-vit-tagger-v3` revision pinned by clip-multilingual-ort.
const TAGGER_REVISION: &str = "7f6b584d0bd3f55c4531f14ba3d4761b2bccdc0f";
// SHA-256 of the files at the revisions and release pinned above.
const TAGGER_MODEL_SHA256: &str = "35f23693620b668f4d53fd3c62bf65e40af739bc52c7eb0fbc49258b58d065b6";
const TAGGER_TAGS_SHA256: &str = "298633d94d0031d2081c0893f29c82eab7f0df00b08483ba8f29d1e979441217";
const ORT_ZIP_SHA256: &str = "5869e26bb25314375f2d5ef1877e3ea06b1543d6c710e6e4a1ec2f7177ab4b2c";
const ORT_DLL_SHA256: &str = "cb2fa518b18356617f6f9f460c012501da2819ec7e5c1d80bd8f5de20492db0c";

/// ONNX Runtime release that the `ort` version used by clip-multilingual-ort
/// (2.0.0-rc.15) is built against. Older DLLs are not ABI compatible.
pub const ORT_RUNTIME_VERSION: &str = "1.31.1";
#[cfg(target_os = "windows")]
const ORT_DLL_NAME: &str = "onnxruntime.dll";
#[cfg(not(target_os = "windows"))]
const ORT_DLL_NAME: &str = "libonnxruntime.so";

fn model_url(file: &str) -> String {
    format!("https://huggingface.co/SmilingWolf/wd-vit-tagger-v3/resolve/{TAGGER_REVISION}/{file}")
}

#[cfg(target_os = "windows")]
fn ort_runtime_url() -> String {
    let v = ORT_RUNTIME_VERSION;
    format!("https://github.com/microsoft/onnxruntime/releases/download/v{v}/onnxruntime-win-x64-{v}.zip")
}

pub struct TaggerSession {
    tagger: Tagger,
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

fn runtime_root(config_dir: &Path) -> PathBuf {
    config_dir.join("runtime")
}

pub fn runtime_dir(config_dir: &Path) -> PathBuf {
    runtime_root(config_dir).join(ORT_RUNTIME_VERSION)
}

pub fn runtime_dll_path(config_dir: &Path) -> PathBuf {
    runtime_dir(config_dir).join(ORT_DLL_NAME)
}

pub fn is_model_installed(config_dir: &Path) -> bool {
    let dir = model_dir(config_dir);
    dir.join("model.onnx").exists() && dir.join("selected_tags.csv").exists()
}

/// True when the ONNX Runtime DLL for [`ORT_RUNTIME_VERSION`] is present and,
/// on Windows, its file version says so.
pub fn is_runtime_installed(config_dir: &Path) -> bool {
    let dll = runtime_dll_path(config_dir);
    dll.exists() && dll_version_matches(&dll)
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
pub async fn download_model(
    http: &reqwest::Client,
    config_dir: &Path,
    mut on_progress: impl FnMut(&str, u64, Option<u64>),
) -> Result<()> {
    let dir = model_dir(config_dir);
    std::fs::create_dir_all(&dir)?;
    download_to(
        http,
        &model_url("model.onnx"),
        &dir.join("model.onnx"),
        "model.onnx",
        Some(TAGGER_MODEL_SHA256),
        &mut on_progress,
    )
    .await?;
    download_to(
        http,
        &model_url("selected_tags.csv"),
        &dir.join("selected_tags.csv"),
        "selected_tags.csv",
        Some(TAGGER_TAGS_SHA256),
        &mut on_progress,
    )
    .await?;
    download_runtime(http, config_dir, &mut on_progress).await?;
    Ok(())
}

/// Download and extract the official ONNX Runtime onnxruntime.dll into
/// `runtime/<version>/`, and remove runtimes of other versions.
#[cfg(target_os = "windows")]
pub async fn download_runtime(
    http: &reqwest::Client,
    config_dir: &Path,
    on_progress: &mut impl FnMut(&str, u64, Option<u64>),
) -> Result<()> {
    let dest = runtime_dll_path(config_dir);
    if is_runtime_installed(config_dir) {
        on_progress(ORT_DLL_NAME, 1, Some(1));
        remove_other_runtimes(config_dir);
        return Ok(());
    }
    let _ = std::fs::remove_file(&dest);
    std::fs::create_dir_all(runtime_dir(config_dir))?;
    let zip_path = runtime_dir(config_dir).join("ort.zip");
    let _ = std::fs::remove_file(&zip_path);
    download_to(http, &ort_runtime_url(), &zip_path, "onnxruntime.zip", Some(ORT_ZIP_SHA256), on_progress).await?;

    on_progress("onnxruntime.zip 展開中", 0, None);
    let f = std::fs::File::open(&zip_path)?;
    let mut zip = zip::ZipArchive::new(f)?;
    let mut found = false;
    for i in 0..zip.len() {
        let mut entry = zip.by_index(i)?;
        let name = entry.name().to_string();
        if name.ends_with(&format!("/lib/{}", ORT_DLL_NAME)) {
            let mut out = std::fs::File::create(&dest)?;
            std::io::copy(&mut entry, &mut out)?;
            found = true;
            break;
        }
    }
    drop(zip);
    let _ = std::fs::remove_file(&zip_path);
    if !found {
        return Err(anyhow!("{} not found in archive", ORT_DLL_NAME));
    }
    if !dll_version_matches(&dest) {
        let _ = std::fs::remove_file(&dest);
        return Err(anyhow!(
            "downloaded {} is not version {}",
            ORT_DLL_NAME,
            ORT_RUNTIME_VERSION
        ));
    }
    remove_other_runtimes(config_dir);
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

/// Removes `runtime/<other version>/` left by earlier Diver versions.
#[cfg(target_os = "windows")]
fn remove_other_runtimes(config_dir: &Path) {
    let Ok(entries) = std::fs::read_dir(runtime_root(config_dir)) else {
        return;
    };
    for e in entries.flatten() {
        if e.file_name() != ORT_RUNTIME_VERSION && e.path().is_dir() {
            match std::fs::remove_dir_all(e.path()) {
                Ok(()) => eprintln!("[ml] removed old ONNX Runtime {:?}", e.path()),
                Err(err) => eprintln!("[ml] could not remove {:?}: {}", e.path(), err),
            }
        }
    }
}

/// Startup check. Installs from Diver 0.1.0 have ONNX Runtime 1.22.0, which
/// the current `ort` cannot load. If a model is installed but the matching
/// runtime is not, fetch it in the background.
pub fn upgrade_runtime_if_needed(config_dir: PathBuf, http: reqwest::Client) {
    let any_model = is_model_installed(&config_dir) || crate::clip::is_installed(&config_dir);
    if !any_model || is_runtime_installed(&config_dir) {
        return;
    }
    tauri::async_runtime::spawn(async move {
        eprintln!("[ml] ONNX Runtime {} missing; downloading", ORT_RUNTIME_VERSION);
        let mut quiet = |_: &str, _: u64, _: Option<u64>| {};
        match download_runtime(&http, &config_dir, &mut quiet).await {
            Ok(()) => eprintln!("[ml] ONNX Runtime {} ready", ORT_RUNTIME_VERSION),
            Err(e) => eprintln!("[ml] ONNX Runtime download failed: {}", e),
        }
    });
}

/// Loads ONNX Runtime from `runtime/<version>/` once per process. Must run
/// before any model is loaded.
pub fn ensure_runtime(config_dir: &Path) -> Result<()> {
    let dll = runtime_dll_path(config_dir);
    if !is_runtime_installed(config_dir) {
        return Err(anyhow!(
            "ONNX Runtime {} not found at {:?}. Click 'モデルをダウンロード' to install it.",
            ORT_RUNTIME_VERSION,
            dll
        ));
    }
    // The DLL is loaded into this process, so check it is the file that came
    // out of the verified release archive.
    if !file_sha256_matches(&dll, ORT_DLL_SHA256) {
        let _ = std::fs::remove_file(&dll);
        return Err(anyhow!(
            "ONNX Runtime {} at {:?} did not match its checksum and was removed. Download the model again.",
            ORT_RUNTIME_VERSION,
            dll
        ));
    }
    clip_multilingual_ort::runtime::init_from(&dll).map_err(|e| anyhow!("{}", e))
}

pub(crate) fn file_sha256_matches(path: &Path, want: &str) -> bool {
    use sha2::Digest;
    let Ok(mut f) = std::fs::File::open(path) else { return false };
    let mut hasher = sha2::Sha256::new();
    if std::io::copy(&mut f, &mut hasher).is_err() {
        return false;
    }
    format!("{:x}", hasher.finalize()).eq_ignore_ascii_case(want)
}

#[cfg(target_os = "windows")]
fn dll_version_matches(path: &Path) -> bool {
    matches!(
        dll_file_version(path),
        Some((major, minor, patch)) if format!("{major}.{minor}.{patch}") == ORT_RUNTIME_VERSION
    )
}

#[cfg(not(target_os = "windows"))]
fn dll_version_matches(_path: &Path) -> bool {
    true
}

/// Reads (major, minor, build) from a DLL's version resource.
#[cfg(target_os = "windows")]
fn dll_file_version(path: &Path) -> Option<(u16, u16, u16)> {
    use std::os::windows::ffi::OsStrExt;
    use windows::core::{w, PCWSTR};
    use windows::Win32::Storage::FileSystem::{
        GetFileVersionInfoSizeW, GetFileVersionInfoW, VerQueryValueW, VS_FIXEDFILEINFO,
    };
    let wide: Vec<u16> = path.as_os_str().encode_wide().chain(Some(0)).collect();
    let name = PCWSTR(wide.as_ptr());
    // SAFETY: `wide` is NUL-terminated and outlives the calls; `buf` is sized
    // by GetFileVersionInfoSizeW; VerQueryValueW returns a pointer into `buf`
    // whose length is checked before it is read as VS_FIXEDFILEINFO.
    unsafe {
        let size = GetFileVersionInfoSizeW(name, None);
        if size == 0 {
            return None;
        }
        let mut buf = vec![0u8; size as usize];
        GetFileVersionInfoW(name, 0, size, buf.as_mut_ptr().cast()).ok()?;
        let mut info: *mut std::ffi::c_void = std::ptr::null_mut();
        let mut len = 0u32;
        let found = VerQueryValueW(buf.as_ptr().cast(), w!("\\"), &mut info, &mut len).as_bool();
        if !found || info.is_null() || (len as usize) < std::mem::size_of::<VS_FIXEDFILEINFO>() {
            return None;
        }
        let fi = &*(info as *const VS_FIXEDFILEINFO);
        Some((
            (fi.dwFileVersionMS >> 16) as u16,
            (fi.dwFileVersionMS & 0xffff) as u16,
            (fi.dwFileVersionLS >> 16) as u16,
        ))
    }
}

/// Downloads `url` to `dest` through a `.part` file. With `sha256`, the file
/// is hashed while it streams and is kept only if the hash matches.
pub(crate) async fn download_to(
    http: &reqwest::Client,
    url: &str,
    dest: &Path,
    label: &str,
    sha256: Option<&str>,
    on_progress: &mut impl FnMut(&str, u64, Option<u64>),
) -> Result<()> {
    if dest.exists() {
        on_progress(label, 1, Some(1));
        return Ok(());
    }
    // The shared client stops any request after 60 s. That cut model files of
    // several hundred MB short on slower connections, so lift it here.
    let resp = http
        .get(url)
        .timeout(std::time::Duration::from_secs(6 * 60 * 60))
        .send()
        .await?
        .error_for_status()?;
    let total = resp.content_length();
    let mut downloaded: u64 = 0;
    let mut stream = resp.bytes_stream();
    use futures_util::StreamExt;
    let tmp = dest.with_extension("part");
    let mut out = std::fs::File::create(&tmp)?;
    use sha2::Digest;
    use std::io::Write;
    let mut hasher = sha2::Sha256::new();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk?;
        hasher.update(&chunk);
        out.write_all(&chunk)?;
        downloaded += chunk.len() as u64;
        on_progress(label, downloaded, total);
    }
    out.sync_all()?;
    drop(out);
    if let Some(want) = sha256 {
        let got = format!("{:x}", hasher.finalize());
        if !got.eq_ignore_ascii_case(want) {
            let _ = std::fs::remove_file(&tmp);
            return Err(anyhow!("{}: SHA-256 mismatch (got {}, expected {})", label, got, want));
        }
    }
    std::fs::rename(&tmp, dest)?;
    Ok(())
}

pub fn load_session(config_dir: &Path) -> Result<TaggerSession> {
    if !is_model_installed(config_dir) {
        return Err(anyhow!("model files not installed"));
    }
    ensure_runtime(config_dir)?;
    let tagger = Tagger::load(&TaggerPaths::in_dir(model_dir(config_dir)))
        .map_err(|e| anyhow!("failed to load WD-Tagger: {}", e))?;
    Ok(TaggerSession {
        tagger,
        model_name: MODEL_NAME.to_string(),
    })
}

impl TaggerSession {
    /// Tags above the thresholds (general 0.35, character 0.85, rating
    /// dropped), highest score first.
    pub fn tag_image(&mut self, img: &DynamicImage) -> Result<Vec<(String, f32)>> {
        let tags = self.tagger.tag(img).map_err(|e| anyhow!("{}", e))?;
        Ok(tags.into_iter().map(|t| (t.name, t.score)).collect())
    }
}
