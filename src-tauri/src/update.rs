//! Update check against the GitHub release of this repository.
//!
//! `check_update` reads the latest published release, `install_update`
//! downloads its `-setup.exe`, checks its size and SHA-256, starts it and
//! closes the app so the installer can replace the files.

use anyhow::{anyhow, Result};
use serde::Serialize;
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter};

const REPO: &str = "khrtz/diver";
const CURRENT: &str = env!("CARGO_PKG_VERSION");

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub current: String,
    pub latest: String,
    pub available: bool,
    pub notes: String,
    pub page_url: String,
    pub asset_url: Option<String>,
    pub asset_size: Option<u64>,
    pub asset_digest: Option<String>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct Progress {
    done: u64,
    total: Option<u64>,
}

fn client() -> Result<reqwest::Client> {
    Ok(reqwest::Client::builder()
        .user_agent(concat!("Diver/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(std::time::Duration::from_secs(15))
        .build()?)
}

fn parse_version(s: &str) -> Option<(u64, u64, u64)> {
    let s = s.trim().trim_start_matches('v');
    let core = s.split(['-', '+']).next()?;
    let mut it = core.split('.').map(|p| p.parse::<u64>().ok());
    Some((it.next()??, it.next().flatten().unwrap_or(0), it.next().flatten().unwrap_or(0)))
}

async fn fetch_latest() -> Result<UpdateInfo> {
    let url = format!("https://api.github.com/repos/{}/releases/latest", REPO);
    let v: serde_json::Value = client()?
        .get(&url)
        .header("Accept", "application/vnd.github+json")
        .send()
        .await?
        .error_for_status()?
        .json()
        .await?;
    let tag = v["tag_name"].as_str().unwrap_or_default().to_string();
    let latest = tag.trim_start_matches('v').to_string();
    let available = match (parse_version(&latest), parse_version(CURRENT)) {
        (Some(l), Some(c)) => l > c,
        _ => false,
    };
    let asset = v["assets"].as_array().and_then(|a| {
        a.iter().find(|x| {
            x["name"]
                .as_str()
                .map(|n| n.ends_with("-setup.exe"))
                .unwrap_or(false)
        })
    });
    Ok(UpdateInfo {
        current: CURRENT.to_string(),
        latest,
        available,
        notes: v["body"].as_str().unwrap_or_default().to_string(),
        page_url: v["html_url"]
            .as_str()
            .map(str::to_string)
            .unwrap_or_else(|| format!("https://github.com/{}/releases/latest", REPO)),
        asset_url: asset.and_then(|a| a["browser_download_url"].as_str().map(str::to_string)),
        asset_size: asset.and_then(|a| a["size"].as_u64()),
        asset_digest: asset.and_then(|a| a["digest"].as_str().map(str::to_string)),
    })
}

#[tauri::command]
pub async fn check_update() -> Result<UpdateInfo, String> {
    fetch_latest().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn install_update(app: AppHandle) -> Result<(), String> {
    run_install(&app).await.map_err(|e| e.to_string())
}

async fn run_install(app: &AppHandle) -> Result<()> {
    // Re-read the release here instead of trusting a URL from the page.
    let info = fetch_latest().await?;
    if !info.available {
        return Err(anyhow!("no newer release"));
    }
    let url = info.asset_url.ok_or_else(|| anyhow!("the release has no installer"))?;
    let prefix = format!("https://github.com/{}/releases/download/", REPO);
    if !url.starts_with(&prefix) {
        return Err(anyhow!("unexpected download URL"));
    }
    let name = url.rsplit('/').next().unwrap_or("Diver-setup.exe").to_string();
    let digest = info
        .asset_digest
        .as_deref()
        .and_then(|d| d.strip_prefix("sha256:"))
        .map(str::to_string)
        .ok_or_else(|| anyhow!("the release has no checksum for its installer"))?;
    // A fresh folder per update, so nothing left behind can be swapped in.
    let dir = std::env::temp_dir().join(format!(
        "diver-update-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0)
    ));
    std::fs::create_dir_all(&dir)?;
    let dest = dir.join(&name);
    std::fs::remove_file(&dest).ok();

    let http = client()?;
    let mut on_progress = |_: &str, done: u64, total: Option<u64>| {
        let _ = app.emit("update-progress", Progress { done, total });
    };
    crate::ml::download_to(&http, &url, &dest, &name, None, &mut on_progress).await?;

    let bytes = std::fs::read(&dest)?;
    if let Some(size) = info.asset_size {
        if bytes.len() as u64 != size {
            std::fs::remove_file(&dest).ok();
            return Err(anyhow!("size mismatch"));
        }
    }
    let got = format!("{:x}", Sha256::digest(&bytes));
    if !got.eq_ignore_ascii_case(&digest) {
        std::fs::remove_file(&dest).ok();
        return Err(anyhow!("checksum mismatch"));
    }

    std::process::Command::new(&dest).spawn()?;
    app.exit(0);
    Ok(())
}
