use anyhow::{anyhow, bail, Context, Result};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;

use crate::{db, import, models, state::AppState};

#[derive(Debug, Deserialize)]
#[serde(tag = "action", rename_all = "camelCase")]
pub enum NativeRequest {
    Ping,
    GetDestinations,
    SaveImage(SaveImageRequest),
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveImageRequest {
    pub url: String,
    pub filename: Option<String>,
    pub page_url: Option<String>,
    pub page_title: Option<String>,
    pub library_id: Option<i64>,
    pub folder_id: Option<i64>,
    pub board_id: Option<i64>,
}

#[derive(Debug, Serialize)]
#[serde(tag = "type", content = "data", rename_all = "camelCase")]
pub enum NativeResponse {
    Pong { version: String },
    Destinations(DestinationsResponse),
    Saved(SaveImageResponse),
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DestinationsResponse {
    pub active_library_id: Option<i64>,
    pub libraries: Vec<models::Library>,
    pub folders: Vec<models::Folder>,
    pub boards: Vec<models::Board>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveImageResponse {
    pub item_id: i64,
    pub library_id: i64,
    pub deduped: bool,
    pub folder_id: Option<i64>,
    pub board_id: Option<i64>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeEnvelope {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub data: Option<NativeResponse>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

pub async fn handle_native_request(
    config_dir: PathBuf,
    request: NativeRequest,
) -> NativeEnvelope {
    match handle_native_request_inner(config_dir, request).await {
        Ok(data) => NativeEnvelope {
            ok: true,
            data: Some(data),
            error: None,
        },
        Err(error) => NativeEnvelope {
            ok: false,
            data: None,
            error: Some(error.to_string()),
        },
    }
}

async fn handle_native_request_inner(
    config_dir: PathBuf,
    request: NativeRequest,
) -> Result<NativeResponse> {
    match request {
        NativeRequest::Ping => Ok(NativeResponse::Pong {
            version: env!("CARGO_PKG_VERSION").to_string(),
        }),
        NativeRequest::GetDestinations => {
            let state = AppState::new(config_dir)?;
            let active_library_id = *state.active_library_id.read();
            Ok(NativeResponse::Destinations(DestinationsResponse {
                active_library_id,
                libraries: db::list_libraries(&state.pool)?,
                folders: db::list_folders(&state.pool, None)?,
                boards: db::list_boards(&state.pool, None)?,
            }))
        }
        NativeRequest::SaveImage(req) => {
            let state = AppState::new(config_dir)?;
            let saved = save_image(&state, req).await?;
            Ok(NativeResponse::Saved(saved))
        }
    }
}

async fn save_image(state: &AppState, req: SaveImageRequest) -> Result<SaveImageResponse> {
    if req.url.trim().is_empty() {
        bail!("画像URLが空です");
    }

    let library_id = req
        .library_id
        .or_else(|| *state.active_library_id.read())
        .ok_or_else(|| anyhow!("ライブラリが設定されていません"))?;
    ensure_library_exists(state, library_id)?;

    if let Some(folder_id) = req.folder_id {
        ensure_folder_belongs_to_library(state, folder_id, library_id)?;
    }
    if let Some(board_id) = req.board_id {
        ensure_board_belongs_to_library(state, board_id, library_id)?;
    }

    let bytes = download_image(state, &req.url).await?;
    let filename = req
        .filename
        .as_deref()
        .and_then(clean_filename)
        .or_else(|| filename_from_url(&req.url));
    let source_site = req
        .page_url
        .as_deref()
        .and_then(source_site_from_str)
        .or_else(|| source_site_from_str(&req.url));

    let result = import::ingest_bytes(
        state,
        library_id,
        &bytes,
        filename.as_deref(),
        Some(&req.url),
        source_site.as_deref(),
        req.page_title.as_deref(),
        None,
    )?;

    if let Some(folder_id) = req.folder_id {
        db::set_item_folder(&state.pool, result.item_id, Some(folder_id))?;
    }
    if let Some(board_id) = req.board_id {
        add_to_board_center(state, board_id, result.item_id)?;
    }

    // Native OS toast — bottom-right of the screen, like Eagle.
    let dest_label = describe_destination(state, library_id, req.folder_id, req.board_id);
    show_native_notification(&dest_label, result.deduped, filename.as_deref());

    Ok(SaveImageResponse {
        item_id: result.item_id,
        library_id,
        deduped: result.deduped,
        folder_id: req.folder_id,
        board_id: req.board_id,
    })
}

fn describe_destination(
    state: &AppState,
    library_id: i64,
    folder_id: Option<i64>,
    board_id: Option<i64>,
) -> String {
    let lib_name = state
        .libraries
        .read()
        .iter()
        .find(|l| l.id == library_id)
        .map(|l| l.name.clone())
        .unwrap_or_else(|| format!("Library {}", library_id));

    if let Some(folder_id) = folder_id {
        if let Ok(folders) = db::list_folders(&state.pool, Some(library_id)) {
            if let Some(f) = folders.iter().find(|f| f.id == folder_id) {
                return format!("{} / {}", lib_name, f.name);
            }
        }
    }
    if let Some(board_id) = board_id {
        if let Ok(boards) = db::list_boards(&state.pool, Some(library_id)) {
            if let Some(b) = boards.iter().find(|b| b.id == board_id) {
                return format!("{} / {}", lib_name, b.name);
            }
        }
    }
    lib_name
}

fn show_native_notification(dest_label: &str, deduped: bool, filename: Option<&str>) {
    let summary = if deduped {
        "Diver: 保存済みの画像です"
    } else {
        "Diver に保存しました"
    };
    let body = match filename {
        Some(f) if !f.is_empty() => format!("{}\n{}", dest_label, f),
        _ => dest_label.to_string(),
    };
    let mut n = notify_rust::Notification::new();
    n.summary(summary).body(&body).appname("Diver");
    #[cfg(target_os = "windows")]
    {
        // Use the Windows shell's generic AUMID so the toast actually surfaces.
        // Without this it can silently no-op.
        n.app_id("Diver");
    }
    let _ = n.show();
}

/// GETs a URL from the web, following up to 5 redirects by hand so every hop
/// can be checked. A page the user visits decides this URL, so addresses on
/// this PC or the local network are refused: the host must not become a way
/// to probe or fetch from them.
async fn fetch_public(state: &AppState, mut url: url::Url) -> Result<reqwest::Response> {
    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(std::time::Duration::from_secs(60))
        .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36")
        .build()?;
    let _ = state;
    for _ in 0..=5 {
        ensure_public_host(&url).await?;
        let resp = client.get(url.clone()).send().await.context("画像を取得できません")?;
        if !resp.status().is_redirection() {
            return Ok(resp);
        }
        let loc = resp
            .headers()
            .get(reqwest::header::LOCATION)
            .and_then(|v| v.to_str().ok())
            .ok_or_else(|| anyhow!("リダイレクト先がありません"))?;
        url = url.join(loc).context("リダイレクト先を解析できません")?;
        if !matches!(url.scheme(), "http" | "https") {
            bail!("http/httpsの画像URLのみ保存できます");
        }
    }
    bail!("リダイレクトが多すぎます")
}

async fn ensure_public_host(url: &url::Url) -> Result<()> {
    let host = url.host_str().ok_or_else(|| anyhow!("ホストがありません"))?;
    let port = url.port_or_known_default().unwrap_or(443);
    let addrs = tokio::net::lookup_host((host.trim_matches(['[', ']']), port))
        .await
        .context("ホスト名を解決できません")?;
    for a in addrs {
        if !is_public_ip(a.ip()) {
            bail!("ローカルネットワークのアドレスからは保存できません");
        }
    }
    Ok(())
}

fn is_public_ip(ip: std::net::IpAddr) -> bool {
    match ip {
        std::net::IpAddr::V4(v4) => {
            let o = v4.octets();
            !(v4.is_loopback()
                || v4.is_private()
                || v4.is_link_local()
                || v4.is_unspecified()
                || v4.is_broadcast()
                || v4.is_multicast()
                || o[0] == 0
                || (o[0] == 100 && (64..128).contains(&o[1])))
        }
        std::net::IpAddr::V6(v6) => {
            if let Some(v4) = v6.to_ipv4_mapped() {
                return is_public_ip(std::net::IpAddr::V4(v4));
            }
            let s = v6.segments();
            !(v6.is_loopback()
                || v6.is_unspecified()
                || v6.is_multicast()
                || (s[0] & 0xfe00) == 0xfc00
                || (s[0] & 0xffc0) == 0xfe80)
        }
    }
}

async fn download_image(state: &AppState, url: &str) -> Result<Vec<u8>> {
    let parsed = url::Url::parse(url).context("画像URLを解析できません")?;
    match parsed.scheme() {
        "http" | "https" => {}
        _ => bail!("http/httpsの画像URLのみ保存できます"),
    }

    let response = fetch_public(state, parsed).await?;
    if !response.status().is_success() {
        bail!("画像の取得に失敗しました: HTTP {}", response.status());
    }
    crate::url_import::read_body_limited(response)
        .await
        .context("画像データを読み込めません")
}

fn ensure_library_exists(state: &AppState, library_id: i64) -> Result<()> {
    if state.libraries.read().iter().any(|library| library.id == library_id) {
        Ok(())
    } else {
        bail!("ライブラリが見つかりません: {}", library_id)
    }
}

fn ensure_folder_belongs_to_library(
    state: &AppState,
    folder_id: i64,
    library_id: i64,
) -> Result<()> {
    let folders = db::list_folders(&state.pool, Some(library_id))?;
    if folders.iter().any(|folder| folder.id == folder_id) {
        Ok(())
    } else {
        bail!("フォルダがライブラリ内に見つかりません: {}", folder_id)
    }
}

fn ensure_board_belongs_to_library(
    state: &AppState,
    board_id: i64,
    library_id: i64,
) -> Result<()> {
    let boards = db::list_boards(&state.pool, Some(library_id))?;
    if boards.iter().any(|board| board.id == board_id) {
        Ok(())
    } else {
        bail!("ボードがライブラリ内に見つかりません: {}", board_id)
    }
}

fn add_to_board_center(state: &AppState, board_id: i64, item_id: i64) -> Result<()> {
    let item = db::get_item(&state.pool, item_id)?
        .ok_or_else(|| anyhow!("保存したアイテムが見つかりません: {}", item_id))?;
    let tile = 240.0;
    let aspect = match (item.width, item.height) {
        (Some(width), Some(height)) if width > 0 && height > 0 => width as f64 / height as f64,
        _ => 1.0,
    };
    let (width, height) = if aspect >= 1.0 {
        (tile, tile / aspect)
    } else {
        (tile * aspect, tile)
    };
    db::add_item_to_board(
        &state.pool,
        board_id,
        item_id,
        -width / 2.0,
        -height / 2.0,
        width,
        height,
        chrono::Utc::now().timestamp(),
    )
}

fn clean_filename(filename: &str) -> Option<String> {
    let cleaned = filename
        .chars()
        .filter(|ch| !matches!(ch, '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|'))
        .collect::<String>()
        .trim()
        .to_string();
    if cleaned.is_empty() {
        None
    } else {
        Some(cleaned)
    }
}

fn filename_from_url(raw_url: &str) -> Option<String> {
    let url = url::Url::parse(raw_url).ok()?;
    let segment = url.path_segments()?.filter(|segment| !segment.is_empty()).last()?;
    clean_filename(segment)
}

fn source_site_from_str(raw_url: &str) -> Option<String> {
    url::Url::parse(raw_url)
        .ok()
        .and_then(|url| url.host_str().map(ToOwned::to_owned))
}
