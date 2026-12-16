use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::Arc;
use tauri::{AppHandle, Manager, State};

use crate::clip;
use crate::db;
use crate::import;
use crate::ml;
use crate::models::{
    Board, BoardItem, Collection, Folder, Item, ItemQuery, Library, SourceFacet, Tag,
};
use crate::phash;
use crate::thumb;
use crate::reporter::Reporter;
use crate::state::AppState;
use crate::url_import;

type AppStateArc = Arc<AppState>;

fn err<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub libraries: Vec<Library>,
    pub active_library_id: Option<i64>,
    pub config_dir: String,
}

#[tauri::command]
pub fn app_info(state: State<AppStateArc>) -> Result<AppInfo, String> {
    let libraries = db::list_libraries(&state.pool).map_err(err)?;
    Ok(AppInfo {
        libraries,
        active_library_id: state.active_library_id.read().clone(),
        config_dir: state.config_dir.to_string_lossy().into_owned(),
    })
}

#[tauri::command]
pub fn list_libraries(state: State<AppStateArc>) -> Result<Vec<Library>, String> {
    db::list_libraries(&state.pool).map_err(err)
}

#[tauri::command]
pub fn add_library(
    app: AppHandle,
    state: State<AppStateArc>,
    name: String,
    path: String,
) -> Result<i64, String> {
    let p = PathBuf::from(&path);
    let id = state.add_library(&name, &p).map_err(err)?;
    allow_asset_dir(&app, &p);
    Ok(id)
}

/// The page can load files through the asset protocol only from the data
/// folder and the library folders, not from anywhere on disk.
pub fn allow_asset_dirs(app: &AppHandle, state: &AppState) {
    allow_asset_dir(app, &state.config_dir);
    for lib in state.libraries.read().iter() {
        allow_asset_dir(app, std::path::Path::new(&lib.root_path));
    }
}

fn allow_asset_dir(app: &AppHandle, dir: &std::path::Path) {
    if let Err(e) = app.asset_protocol_scope().allow_directory(dir, true) {
        eprintln!("asset scope: {:?}: {}", dir, e);
    }
}

#[tauri::command]
pub fn rename_library(state: State<AppStateArc>, id: i64, name: String) -> Result<(), String> {
    db::rename_library(&state.pool, id, &name).map_err(err)?;
    state.refresh_libraries().map_err(err)?;
    Ok(())
}

#[tauri::command]
pub fn delete_library(state: State<AppStateArc>, id: i64) -> Result<(), String> {
    db::delete_library(&state.pool, id).map_err(err)?;
    state.refresh_libraries().map_err(err)?;
    // If we deleted the active one, fall back to first remaining
    let active = *state.active_library_id.read();
    if active == Some(id) {
        let libs = state.libraries.read();
        let next = libs.first().map(|l| l.id);
        drop(libs);
        match next {
            Some(nid) => state.set_active_library(nid).map_err(err)?,
            None => {
                db::set_setting(&state.pool, "active_library_id", "").map_err(err)?;
                *state.active_library_id.write() = None;
            }
        }
    }
    Ok(())
}

#[tauri::command]
pub fn set_active_library(state: State<AppStateArc>, id: i64) -> Result<(), String> {
    state.set_active_library(id).map_err(err)
}

// ---------- folders ----------

#[tauri::command]
pub fn list_folders(
    state: State<AppStateArc>,
    library_id: Option<i64>,
) -> Result<Vec<Folder>, String> {
    db::list_folders(&state.pool, library_id).map_err(err)
}

#[tauri::command]
pub fn create_folder(
    state: State<AppStateArc>,
    name: String,
    parent_id: Option<i64>,
    library_id: Option<i64>,
) -> Result<i64, String> {
    db::create_folder(&state.pool, &name, parent_id, library_id).map_err(err)
}

#[tauri::command]
pub fn rename_folder(state: State<AppStateArc>, id: i64, name: String) -> Result<(), String> {
    db::rename_folder(&state.pool, id, &name).map_err(err)
}

#[tauri::command]
pub fn list_subfolders(
    state: State<AppStateArc>,
    library_id: Option<i64>,
    parent_id: Option<i64>,
) -> Result<Vec<Folder>, String> {
    db::list_subfolders(&state.pool, library_id, parent_id).map_err(err)
}

#[tauri::command]
pub fn folder_collage_items(
    state: State<AppStateArc>,
    folder_id: i64,
    limit: Option<i64>,
) -> Result<Vec<i64>, String> {
    db::folder_collage_items(&state.pool, folder_id, limit.unwrap_or(4)).map_err(err)
}

#[tauri::command]
pub fn delete_folder(state: State<AppStateArc>, id: i64) -> Result<(), String> {
    db::delete_folder(&state.pool, id).map_err(err)
}

// ---------- collections ----------

#[tauri::command]
pub fn list_collections(state: State<AppStateArc>) -> Result<Vec<Collection>, String> {
    db::list_collections(&state.pool).map_err(err)
}

#[tauri::command]
pub fn create_collection(
    state: State<AppStateArc>,
    name: String,
    parent_id: Option<i64>,
) -> Result<i64, String> {
    db::create_collection(&state.pool, &name, parent_id).map_err(err)
}

#[tauri::command]
pub fn delete_collection(state: State<AppStateArc>, id: i64) -> Result<(), String> {
    db::delete_collection(&state.pool, id).map_err(err)
}

#[tauri::command]
pub fn rename_collection(state: State<AppStateArc>, id: i64, name: String) -> Result<(), String> {
    db::rename_collection(&state.pool, id, &name).map_err(err)
}

#[tauri::command]
pub fn set_collection_parent(
    state: State<AppStateArc>,
    id: i64,
    parent_id: Option<i64>,
) -> Result<(), String> {
    db::set_collection_parent(&state.pool, id, parent_id).map_err(err)
}

#[tauri::command]
pub fn set_folder_parent(
    state: State<AppStateArc>,
    id: i64,
    parent_id: Option<i64>,
) -> Result<(), String> {
    db::set_folder_parent(&state.pool, id, parent_id).map_err(err)
}

#[tauri::command]
pub fn add_item_to_collection(
    state: State<AppStateArc>,
    item_id: i64,
    collection_id: i64,
) -> Result<(), String> {
    db::add_item_to_collection(&state.pool, item_id, collection_id).map_err(err)
}

#[tauri::command]
pub fn remove_item_from_collection(
    state: State<AppStateArc>,
    item_id: i64,
    collection_id: i64,
) -> Result<(), String> {
    db::remove_item_from_collection(&state.pool, item_id, collection_id).map_err(err)
}

// ---------- rename ----------

#[tauri::command]
pub fn set_item_title(
    state: State<AppStateArc>,
    item_id: i64,
    title: Option<String>,
) -> Result<(), String> {
    db::set_item_title(&state.pool, item_id, title.as_deref()).map_err(err)
}

// ---------- source facets ----------

#[tauri::command]
pub fn list_source_sites(
    state: State<AppStateArc>,
    library_id: Option<i64>,
) -> Result<Vec<SourceFacet>, String> {
    db::list_source_sites(&state.pool, library_id).map_err(err)
}

#[tauri::command]
pub fn list_authors(
    state: State<AppStateArc>,
    library_id: Option<i64>,
) -> Result<Vec<SourceFacet>, String> {
    db::list_authors(&state.pool, library_id).map_err(err)
}

// ---------- boards ----------

#[tauri::command]
pub fn list_boards(
    state: State<AppStateArc>,
    library_id: Option<i64>,
) -> Result<Vec<Board>, String> {
    db::list_boards(&state.pool, library_id).map_err(err)
}

#[tauri::command]
pub fn create_board(
    state: State<AppStateArc>,
    name: String,
    library_id: Option<i64>,
    parent_id: Option<i64>,
) -> Result<i64, String> {
    let lib_id = library_id.or_else(|| state.active_library_id.read().clone());
    db::create_board(&state.pool, &name, lib_id, parent_id).map_err(err)
}

#[tauri::command]
pub fn rename_board(state: State<AppStateArc>, id: i64, name: String) -> Result<(), String> {
    db::rename_board(&state.pool, id, &name).map_err(err)
}

#[tauri::command]
pub fn set_board_parent(
    state: State<AppStateArc>,
    id: i64,
    parent_id: Option<i64>,
) -> Result<(), String> {
    db::set_board_parent(&state.pool, id, parent_id).map_err(err)
}

#[tauri::command]
pub fn delete_board(state: State<AppStateArc>, id: i64) -> Result<(), String> {
    db::delete_board(&state.pool, id).map_err(err)
}

#[tauri::command]
pub fn get_board_items(
    state: State<AppStateArc>,
    board_id: i64,
) -> Result<Vec<BoardItem>, String> {
    db::get_board_items(&state.pool, board_id).map_err(err)
}

#[tauri::command]
pub fn get_board_view(
    state: State<AppStateArc>,
    board_id: i64,
) -> Result<(Vec<BoardItem>, Vec<Item>), String> {
    let placements = db::get_board_items(&state.pool, board_id).map_err(err)?;
    let ids: Vec<i64> = placements.iter().map(|p| p.item_id).collect();
    let items = db::get_items_by_ids(&state.pool, &ids).map_err(err)?;
    Ok((placements, items))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AddItemToBoardReq {
    pub board_id: i64,
    pub item_id: i64,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    pub z_order: i64,
}

#[tauri::command]
pub fn add_item_to_board(
    state: State<AppStateArc>,
    req: AddItemToBoardReq,
) -> Result<(), String> {
    db::add_item_to_board(
        &state.pool,
        req.board_id,
        req.item_id,
        req.x,
        req.y,
        req.width,
        req.height,
        req.z_order,
    )
    .map_err(err)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateBoardItemReq {
    pub board_id: i64,
    pub item_id: i64,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    pub rotation: f64,
    pub z_order: i64,
}

#[tauri::command]
pub fn update_board_item(
    state: State<AppStateArc>,
    req: UpdateBoardItemReq,
) -> Result<(), String> {
    db::update_board_item(
        &state.pool,
        req.board_id,
        req.item_id,
        req.x,
        req.y,
        req.width,
        req.height,
        req.rotation,
        req.z_order,
    )
    .map_err(err)
}

#[tauri::command]
pub fn remove_item_from_board(
    state: State<AppStateArc>,
    board_id: i64,
    item_id: i64,
) -> Result<(), String> {
    db::remove_item_from_board(&state.pool, board_id, item_id).map_err(err)
}

// ---------- board meta (collab phase 1/2) ----------

#[tauri::command]
pub fn get_board_meta(
    state: State<AppStateArc>,
    board_id: i64,
) -> Result<crate::models::BoardMetaSnapshot, String> {
    db::get_board_meta(&state.pool, board_id).map_err(err)
}

#[tauri::command]
pub fn upsert_board_settings(
    state: State<AppStateArc>,
    settings: crate::models::BoardSettings,
    actor_id: Option<String>,
) -> Result<(), String> {
    db::upsert_board_settings(&state.pool, &settings, actor_id.as_deref()).map_err(err)
}

#[tauri::command]
pub fn upsert_board_annotation(
    state: State<AppStateArc>,
    annotation: crate::models::BoardAnnotationRow,
    actor_id: Option<String>,
) -> Result<(), String> {
    db::upsert_board_annotation(&state.pool, &annotation, actor_id.as_deref()).map_err(err)
}

#[tauri::command]
pub fn upsert_board_annotations_bulk(
    state: State<AppStateArc>,
    annotations: Vec<crate::models::BoardAnnotationRow>,
    actor_id: Option<String>,
) -> Result<(), String> {
    for a in &annotations {
        db::upsert_board_annotation(&state.pool, a, actor_id.as_deref()).map_err(err)?;
    }
    Ok(())
}

#[tauri::command]
pub fn delete_board_annotation(
    state: State<AppStateArc>,
    board_id: i64,
    ann_id: String,
) -> Result<(), String> {
    db::delete_board_annotation(&state.pool, board_id, &ann_id).map_err(err)
}

#[tauri::command]
pub fn upsert_board_image_meta(
    state: State<AppStateArc>,
    meta: crate::models::BoardImageMetaRow,
    actor_id: Option<String>,
) -> Result<(), String> {
    db::upsert_board_image_meta(&state.pool, &meta, actor_id.as_deref()).map_err(err)
}

#[tauri::command]
pub fn append_board_op(
    state: State<AppStateArc>,
    op: crate::models::BoardOp,
) -> Result<(), String> {
    db::append_board_op(&state.pool, &op).map_err(err)
}

#[tauri::command]
pub fn get_board_ops_since(
    state: State<AppStateArc>,
    board_id: i64,
    since_lamport: i64,
    limit: Option<i64>,
) -> Result<Vec<crate::models::BoardOp>, String> {
    db::get_board_ops_since(&state.pool, board_id, since_lamport, limit.unwrap_or(1000))
        .map_err(err)
}

// ---------- tags ----------

#[tauri::command]
pub fn list_tags(state: State<AppStateArc>) -> Result<Vec<Tag>, String> {
    db::list_tags(&state.pool).map_err(err)
}

#[tauri::command]
pub fn add_tag_to_item(
    state: State<AppStateArc>,
    item_id: i64,
    name: String,
) -> Result<(), String> {
    let tag_id = db::ensure_tag(&state.pool, &name, "manual").map_err(err)?;
    db::add_tag_to_item(&state.pool, item_id, tag_id).map_err(err)
}

#[tauri::command]
pub fn remove_tag_from_item(
    state: State<AppStateArc>,
    item_id: i64,
    name: String,
) -> Result<(), String> {
    let tag_id = db::ensure_tag(&state.pool, &name, "manual").map_err(err)?;
    db::remove_tag_from_item(&state.pool, item_id, tag_id).map_err(err)
}

#[tauri::command]
pub fn delete_tag(state: State<AppStateArc>, id: i64) -> Result<(), String> {
    db::delete_tag(&state.pool, id).map_err(err)
}

// ---------- duplicates (pHash) ----------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DuplicateGroup {
    pub item_ids: Vec<i64>,
}

#[tauri::command]
pub fn find_duplicates(
    state: State<AppStateArc>,
    library_id: Option<i64>,
    threshold: Option<u32>,
) -> Result<Vec<DuplicateGroup>, String> {
    let hashes = db::list_all_phashes(&state.pool, library_id).map_err(err)?;
    let t = threshold.unwrap_or(8);
    let groups = phash::cluster_duplicates(&hashes, t);
    Ok(groups
        .into_iter()
        .map(|item_ids| DuplicateGroup { item_ids })
        .collect())
}

#[tauri::command]
pub async fn phash_backfill(
    app: AppHandle,
    state: State<'_, AppStateArc>,
    session_id: String,
    library_id: Option<i64>,
    limit: Option<i64>,
) -> Result<(), String> {
    let s = state.inner().clone();
    let rep = Reporter::new(app, session_id, "重複検出のための pHash 計算".to_string());
    let lib_id = library_id.or_else(|| s.active_library_id.read().clone());
    let ids = db::list_items_missing_phash(&s.pool, lib_id, limit.unwrap_or(5000))
        .map_err(err)?;
    if ids.is_empty() {
        rep.start(Some(0));
        rep.info("対象アイテムなし");
        rep.done(0, 0, 0);
        return Ok(());
    }
    rep.start(Some(ids.len()));

    let mut done = 0usize;
    let mut failed = 0usize;
    for (i, item_id) in ids.iter().enumerate() {
        let path = match import::resolve_item_abs(&s, *item_id, "file") {
            Ok(p) => p,
            Err(e) => {
                failed += 1;
                rep.warn(format!("#{} パス解決失敗: {}", item_id, e));
                continue;
            }
        };
        let id = *item_id;
        let s2 = s.clone();
        let result = tokio::task::spawn_blocking(move || -> anyhow::Result<()> {
            let h = phash::phash_of_file(&path)?;
            db::set_item_phash(&s2.pool, id, h)?;
            Ok(())
        })
        .await
        .map_err(err)?;
        match result {
            Ok(()) => done += 1,
            Err(e) => {
                failed += 1;
                rep.warn(format!("#{} 失敗: {}", id, e));
            }
        }
        rep.progress(i + 1, Some(ids.len()));
    }
    rep.done(done, 0, failed);
    Ok(())
}

// ---------- items ----------

#[tauri::command]
pub fn query_items(state: State<AppStateArc>, query: ItemQuery) -> Result<Vec<Item>, String> {
    db::query_items(&state.pool, &query).map_err(err)
}

#[tauri::command]
pub fn get_item(state: State<AppStateArc>, id: i64) -> Result<Option<Item>, String> {
    db::get_item(&state.pool, id).map_err(err)
}

#[tauri::command]
pub fn set_item_folder(
    state: State<AppStateArc>,
    item_id: i64,
    folder_id: Option<i64>,
) -> Result<(), String> {
    db::set_item_folder(&state.pool, item_id, folder_id).map_err(err)
}

#[tauri::command]
pub fn set_item_favorite(
    state: State<AppStateArc>,
    item_id: i64,
    fav: bool,
) -> Result<(), String> {
    db::set_item_favorite(&state.pool, item_id, fav).map_err(err)
}

#[tauri::command]
pub fn set_item_notes(
    state: State<AppStateArc>,
    item_id: i64,
    notes: Option<String>,
) -> Result<(), String> {
    db::set_item_notes(&state.pool, item_id, notes.as_deref()).map_err(err)
}

/// "Delete" from the user's perspective — moves the item to Trash. Files
/// stay on disk. Use `permanently_delete_item` (or `empty_trash`) to actually
/// remove. Restore via `restore_item`.
#[tauri::command]
pub fn delete_item(state: State<AppStateArc>, id: i64) -> Result<(), String> {
    db::soft_delete_item(&state.pool, id).map_err(err)
}

#[tauri::command]
pub fn restore_item(state: State<AppStateArc>, id: i64) -> Result<(), String> {
    db::restore_item(&state.pool, id).map_err(err)
}

fn resolve_item_paths(state: &AppState, item: &Item) -> (Option<PathBuf>, Option<PathBuf>) {
    let lib_id = item
        .library_id
        .or_else(|| state.active_library_id.read().clone());
    let mut file_abs: Option<PathBuf> = None;
    let mut thumb_abs: Option<PathBuf> = None;
    if let Some(lid) = lib_id {
        if let Ok(root) = state.library_root(lid) {
            file_abs = Some(root.join(&item.file_path));
            if let Some(tp) = &item.thumb_path {
                let abs = root.join(tp);
                if Some(&abs) != file_abs.as_ref() {
                    thumb_abs = Some(abs);
                }
            }
        }
    }
    (file_abs, thumb_abs)
}

fn purge_one(state: &AppState, id: i64) -> Result<(), String> {
    let item = db::get_item(&state.pool, id)
        .map_err(err)?
        .ok_or_else(|| "item not found".to_string())?;
    let (file_abs, thumb_abs) = resolve_item_paths(state, &item);
    db::delete_item(&state.pool, id).map_err(err)?;
    if let Some(p) = file_abs {
        if let Err(e) = std::fs::remove_file(&p) {
            eprintln!("purge: failed to remove file {:?}: {}", p, e);
        }
    }
    if let Some(p) = thumb_abs {
        if let Err(e) = std::fs::remove_file(&p) {
            eprintln!("purge: failed to remove thumb {:?}: {}", p, e);
        }
    }
    if let Some(lid) = item.library_id {
        std::fs::remove_file(thumb::local_thumb_path(&state.config_dir, lid, &item.hash)).ok();
    }
    Ok(())
}

/// Physically delete: drop DB row + remove file + thumbnail from disk.
/// Irreversible.
#[tauri::command]
pub fn permanently_delete_item(state: State<AppStateArc>, id: i64) -> Result<(), String> {
    purge_one(state.inner(), id)
}

/// Physically delete every trashed item in the (optionally library-scoped)
/// trash. Returns the number of items removed.
#[tauri::command]
pub fn empty_trash(
    state: State<AppStateArc>,
    library_id: Option<i64>,
) -> Result<i64, String> {
    let ids = db::list_trashed_item_ids(&state.pool, library_id).map_err(err)?;
    let mut n = 0i64;
    for id in ids {
        if purge_one(state.inner(), id).is_ok() {
            n += 1;
        }
    }
    Ok(n)
}

// ---------- import ----------

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportSummary {
    pub item_id: i64,
    pub deduped: bool,
}

#[tauri::command]
pub async fn import_paths(
    app: AppHandle,
    state: State<'_, AppStateArc>,
    session_id: String,
    paths: Vec<String>,
    library_id: Option<i64>,
) -> Result<Vec<ImportSummary>, String> {
    let lib_id = library_id
        .or_else(|| state.active_library_id.read().clone())
        .ok_or_else(|| "ライブラリが設定されていません".to_string())?;
    let s = state.inner().clone();
    let label = if paths.len() == 1 {
        let p = std::path::Path::new(&paths[0]);
        p.file_name()
            .and_then(|n| n.to_str())
            .map(|n| n.to_string())
            .unwrap_or_else(|| "ファイル".to_string())
    } else {
        format!("{} 個のファイル/フォルダ", paths.len())
    };
    let rep = Reporter::new(app, session_id, label);

    // Expand paths (walk directories) up front to get total count.
    let mut files: Vec<PathBuf> = Vec::new();
    for p in &paths {
        let path = PathBuf::from(p);
        if path.is_dir() {
            files.extend(walkdir(&path));
        } else {
            files.push(path);
        }
    }
    rep.start(Some(files.len()));

    let mut out = Vec::new();
    let mut added = 0usize;
    let mut deduped = 0usize;
    let mut failed = 0usize;

    for (i, path) in files.iter().enumerate() {
        let name = path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("?")
            .to_string();
        rep.info(format!("読み込み中: {}", name));
        let s2 = s.clone();
        let path = path.clone();
        let result = tokio::task::spawn_blocking(move || import::ingest_local_path(&s2, lib_id, &path))
            .await
            .map_err(err)?;
        match result {
            Ok(r) => {
                if r.deduped {
                    deduped += 1;
                    rep.info(format!("既に存在: {}", name));
                } else {
                    added += 1;
                    rep.info(format!("追加完了 #{}: {}", r.item_id, name));
                }
                out.push(ImportSummary {
                    item_id: r.item_id,
                    deduped: r.deduped,
                });
            }
            Err(e) => {
                failed += 1;
                rep.error(format!("失敗: {} ({})", name, e));
            }
        }
        rep.progress(i + 1, Some(files.len()));
    }
    rep.done(added, deduped, failed);
    Ok(out)
}

#[tauri::command]
pub async fn import_bytes(
    app: AppHandle,
    state: State<'_, AppStateArc>,
    session_id: String,
    bytes: Vec<u8>,
    filename: Option<String>,
    library_id: Option<i64>,
) -> Result<ImportSummary, String> {
    let s = state.inner().clone();
    let lib_id = library_id
        .or_else(|| state.active_library_id.read().clone())
        .ok_or_else(|| "ライブラリが設定されていません".to_string())?;
    let label = filename.clone().unwrap_or_else(|| "クリップボード".to_string());
    let rep = Reporter::new(app, session_id, label.clone());
    rep.start(Some(1));
    rep.info(format!("バイト列を取り込み: {} bytes", bytes.len()));
    let r = tokio::task::spawn_blocking(move || {
        import::ingest_bytes(
            &s,
            lib_id,
            &bytes,
            filename.as_deref(),
            None,
            Some("clipboard"),
            None,
            None,
        )
    })
    .await
    .map_err(err)?
    .map_err(|e| {
        rep.fail(e.to_string());
        e.to_string()
    })?;
    if r.deduped {
        rep.info("既に存在（スキップ）");
        rep.done(0, 1, 0);
    } else {
        rep.info(format!("追加完了 #{}", r.item_id));
        rep.done(1, 0, 0);
    }
    Ok(ImportSummary {
        item_id: r.item_id,
        deduped: r.deduped,
    })
}

#[tauri::command]
pub async fn import_url(
    app: AppHandle,
    state: State<'_, AppStateArc>,
    session_id: String,
    url: String,
    library_id: Option<i64>,
) -> Result<Vec<ImportSummary>, String> {
    let s = state.inner().clone();
    let lib_id = library_id
        .or_else(|| state.active_library_id.read().clone())
        .ok_or_else(|| "ライブラリが設定されていません".to_string())?;
    let rep = Reporter::new(app, session_id, url.clone());
    rep.start(None);
    let res = match url_import::ingest_url(&s, &rep, lib_id, &url).await {
        Ok(r) => r,
        Err(e) => {
            rep.error(format!("失敗: {}", e));
            rep.fail(e.to_string());
            return Err(e.to_string());
        }
    };
    let added = res.iter().filter(|r| !r.deduped).count();
    let deduped = res.iter().filter(|r| r.deduped).count();
    rep.done(added, deduped, 0);
    Ok(res
        .into_iter()
        .map(|r| ImportSummary {
            item_id: r.item_id,
            deduped: r.deduped,
        })
        .collect())
}

// Async + spawn_blocking: filling the thumbnail cache can read from a cloud
// drive, which must not hold up the main thread.
#[tauri::command]
pub async fn resolve_item_asset(
    state: State<'_, AppStateArc>,
    item_id: i64,
    kind: String,
) -> Result<String, String> {
    let s = state.inner().clone();
    tokio::task::spawn_blocking(move || import::resolve_item_abs(&s, item_id, &kind))
        .await
        .map_err(err)?
        .map(|p| p.to_string_lossy().into_owned())
        .map_err(err)
}

#[tauri::command]
pub fn reveal_item(state: State<AppStateArc>, item_id: i64) -> Result<(), String> {
    let abs = import::resolve_item_abs(&state, item_id, "file").map_err(err)?;
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer")
            .arg("/select,")
            .arg(abs.as_os_str())
            .spawn()
            .map_err(err)?;
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = abs;
    }
    Ok(())
}

#[tauri::command]
pub fn save_video_thumb(
    state: State<AppStateArc>,
    item_id: i64,
    bytes: Vec<u8>,
    width: Option<i64>,
    height: Option<i64>,
) -> Result<String, String> {
    let item = db::get_item(&state.pool, item_id)
        .map_err(err)?
        .ok_or_else(|| "item not found".to_string())?;
    let lib_id = item
        .library_id
        .or_else(|| state.active_library_id.read().clone())
        .ok_or_else(|| "no library".to_string())?;
    let root = state.library_root(lib_id).map_err(err)?;
    let trel = format!("thumbs/{}.webp", &item.hash[..16]);
    let local = thumb::local_thumb_path(&state.config_dir, lib_id, &item.hash);
    thumb::store_both(&local, &root.join(&trel), &bytes).map_err(err)?;
    db::update_item_thumb(&state.pool, item_id, Some(&trel), width, height).map_err(err)?;
    Ok(trel)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanSummary {
    pub added: usize,
    pub deduped: usize,
    pub failed: usize,
    pub total: usize,
}

#[tauri::command]
pub async fn scan_library(
    app: AppHandle,
    state: State<'_, AppStateArc>,
    session_id: String,
    library_id: i64,
) -> Result<ScanSummary, String> {
    let s = state.inner().clone();
    let root = s.library_root(library_id).map_err(err)?;
    let label = format!(
        "ライブラリスキャン: {}",
        root.file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("(root)")
    );
    let rep = Reporter::new(app, session_id, label);
    rep.start(None);
    rep.info(format!("対象フォルダ: {}", root.display()));

    let root_for_walk = root.clone();
    let files = tokio::task::spawn_blocking(move || import::walk_media_files(&root_for_walk))
        .await
        .map_err(err)?;
    let total = files.len();
    rep.info(format!("{} 個のメディアファイルを発見", total));
    if total == 0 {
        rep.done(0, 0, 0);
        return Ok(ScanSummary {
            added: 0,
            deduped: 0,
            failed: 0,
            total: 0,
        });
    }
    rep.progress(0, Some(total));

    let mut added = 0usize;
    let mut deduped = 0usize;
    let mut failed = 0usize;

    for (i, path) in files.into_iter().enumerate() {
        let s2 = s.clone();
        let path_clone = path.clone();
        let result = tokio::task::spawn_blocking(move || {
            import::ingest_in_place(&s2, library_id, &path_clone)
        })
        .await
        .map_err(err)?;
        match result {
            Ok(r) => {
                if r.deduped {
                    deduped += 1;
                } else {
                    added += 1;
                }
            }
            Err(e) => {
                failed += 1;
                if failed <= 10 {
                    rep.warn(format!("失敗: {} ({})", path.display(), e));
                }
            }
        }
        rep.progress(i + 1, Some(total));
        if (i + 1) % 50 == 0 || (i + 1) == total {
            rep.info(format!(
                "進捗 {}/{} (追加 {} / 重複 {} / 失敗 {})",
                i + 1,
                total,
                added,
                deduped,
                failed
            ));
        }
    }
    rep.done(added, deduped, failed);
    Ok(ScanSummary {
        added,
        deduped,
        failed,
        total,
    })
}

#[tauri::command]
pub fn open_library_dir(state: State<AppStateArc>, library_id: i64) -> Result<(), String> {
    let root = state.library_root(library_id).map_err(err)?;
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer")
            .arg(root.as_os_str())
            .spawn()
            .map_err(err)?;
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = root;
    }
    Ok(())
}

// ---------- Cloud-sync detection ----------
//
// Use the Win32 Cloud Files API (the same mechanism Explorer uses to overlay
// the cloud icon on synced folders) to check whether a path is inside a
// registered cloud sync root, and which provider owns it.

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CloudInfo {
    pub synced: bool,
    pub provider: Option<String>,
}

#[cfg(target_os = "windows")]
fn query_sync_root_at(path: &std::path::Path) -> Option<CloudInfo> {
    use std::os::windows::ffi::OsStrExt;
    use windows::core::PCWSTR;
    use windows::Win32::Storage::CloudFilters::{
        CfGetSyncRootInfoByPath, CF_SYNC_ROOT_INFO_PROVIDER, CF_SYNC_ROOT_PROVIDER_INFO,
    };

    let wide: Vec<u16> = path
        .as_os_str()
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();

    let mut buf = vec![0u8; 4096];
    let mut returned: u32 = 0;

    let res = unsafe {
        CfGetSyncRootInfoByPath(
            PCWSTR(wide.as_ptr()),
            CF_SYNC_ROOT_INFO_PROVIDER,
            buf.as_mut_ptr().cast(),
            buf.len() as u32,
            Some(&mut returned),
        )
    };

    if res.is_err() || returned == 0 {
        return None;
    }

    let info: &CF_SYNC_ROOT_PROVIDER_INFO =
        unsafe { &*(buf.as_ptr() as *const CF_SYNC_ROOT_PROVIDER_INFO) };
    let name_slice: &[u16] = &info.ProviderName;
    let name_len = name_slice.iter().position(|c| *c == 0).unwrap_or(0);
    let provider = String::from_utf16_lossy(&name_slice[..name_len]);

    Some(CloudInfo {
        synced: true,
        provider: if provider.is_empty() {
            None
        } else {
            Some(provider)
        },
    })
}

#[cfg(target_os = "windows")]
fn cloud_info_for(path: &std::path::Path) -> CloudInfo {
    // CfGetSyncRootInfoByPath only succeeds when the path is exactly a
    // registered sync root, so walk up parents until we hit one (or run out).
    let mut current: Option<std::path::PathBuf> = Some(path.to_path_buf());
    while let Some(p) = current {
        if let Some(info) = query_sync_root_at(&p) {
            return info;
        }
        current = p.parent().map(|x| x.to_path_buf());
    }
    CloudInfo {
        synced: false,
        provider: None,
    }
}

#[cfg(not(target_os = "windows"))]
fn cloud_info_for(_path: &std::path::Path) -> CloudInfo {
    CloudInfo {
        synced: false,
        provider: None,
    }
}

#[tauri::command]
pub fn cloud_info_for_path(path: String) -> CloudInfo {
    cloud_info_for(std::path::Path::new(&path))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryCloudInfo {
    pub library_id: i64,
    pub synced: bool,
    pub provider: Option<String>,
}

/// Bulk-check every library's root path. Returned in the same order as the
/// stored libraries; cheap to call on every refresh.
#[tauri::command]
pub fn cloud_info_for_libraries(state: State<AppStateArc>) -> Vec<LibraryCloudInfo> {
    let libs = state.libraries.read();
    libs.iter()
        .map(|l| {
            let info = cloud_info_for(std::path::Path::new(&l.root_path));
            LibraryCloudInfo {
                library_id: l.id,
                synced: info.synced,
                provider: info.provider,
            }
        })
        .collect()
}

// ---------- Screenshot capture ----------

#[tauri::command]
pub async fn capture_screenshot(
    app: AppHandle,
    state: State<'_, AppStateArc>,
    session_id: String,
    library_id: Option<i64>,
) -> Result<ImportSummary, String> {
    let s = state.inner().clone();
    let lib_id = library_id
        .or_else(|| s.active_library_id.read().clone())
        .ok_or_else(|| "ライブラリが設定されていません".to_string())?;

    let rep = Reporter::new(app.clone(), session_id, "スクリーンショット".to_string());
    rep.start(None);
    rep.info("起動前のクリップボード状態を記録...");

    let baseline_hash = tokio::task::spawn_blocking(grab_clipboard_image_hash)
        .await
        .ok()
        .and_then(|r| r.ok());

    if let Some(win) = app.get_webview_window("main") {
        let _ = win.minimize();
    }

    rep.info("Windows スニッピングツールを起動 — 領域を選択してください");
    #[cfg(target_os = "windows")]
    {
        let _ = std::process::Command::new("cmd")
            .args(["/C", "start", "", "ms-screenclip:"])
            .spawn();
    }

    let result = tokio::task::spawn_blocking(move || -> anyhow::Result<Vec<u8>> {
        let timeout = std::time::Duration::from_secs(180);
        let interval = std::time::Duration::from_millis(400);
        let start = std::time::Instant::now();
        loop {
            std::thread::sleep(interval);
            if start.elapsed() > timeout {
                return Err(anyhow::anyhow!(
                    "180 秒以内にスクリーンショットが撮られませんでした"
                ));
            }
            if let Ok(bytes) = grab_clipboard_image_as_png() {
                let h = sha256_hex(&bytes);
                if Some(&h) != baseline_hash.as_ref() {
                    return Ok(bytes);
                }
            }
        }
    })
    .await
    .map_err(err)?;

    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.set_focus();
    }

    let png_bytes = match result {
        Ok(b) => b,
        Err(e) => {
            rep.error(format!("失敗: {}", e));
            rep.fail(e.to_string());
            return Err(e.to_string());
        }
    };

    rep.info(format!("クリップボードから受信: {} bytes", png_bytes.len()));

    let now = chrono::Utc::now();
    let filename = format!("screenshot-{}.png", now.format("%Y%m%d-%H%M%S"));

    let s2 = s.clone();
    let png_bytes2 = png_bytes.clone();
    let filename2 = filename.clone();
    let r = tokio::task::spawn_blocking(move || {
        import::ingest_bytes(
            &s2,
            lib_id,
            &png_bytes2,
            Some(&filename2),
            None,
            Some("screenshot"),
            Some(&filename2),
            None,
        )
    })
    .await
    .map_err(err)?
    .map_err(err)?;

    if r.deduped {
        rep.info("既に存在 (スキップ)");
        rep.done(0, 1, 0);
    } else {
        rep.info(format!("追加完了 #{}: {}", r.item_id, filename));
        rep.done(1, 0, 0);
    }
    Ok(ImportSummary {
        item_id: r.item_id,
        deduped: r.deduped,
    })
}

fn grab_clipboard_image_as_png() -> anyhow::Result<Vec<u8>> {
    use arboard::Clipboard;
    let mut cb = Clipboard::new()?;
    let img = cb.get_image()?;
    let buf: image::RgbaImage =
        image::RgbaImage::from_raw(img.width as u32, img.height as u32, img.bytes.into_owned())
            .ok_or_else(|| anyhow::anyhow!("invalid clipboard image data"))?;
    let mut out = Vec::new();
    buf.write_to(
        &mut std::io::Cursor::new(&mut out),
        image::ImageFormat::Png,
    )?;
    Ok(out)
}

fn grab_clipboard_image_hash() -> anyhow::Result<String> {
    let bytes = grab_clipboard_image_as_png()?;
    Ok(sha256_hex(&bytes))
}

fn sha256_hex(bytes: &[u8]) -> String {
    use sha2::{Digest, Sha256};
    let mut h = Sha256::new();
    h.update(bytes);
    hex::encode(h.finalize())
}

// ---------- AI auto-tagging ----------

#[tauri::command]
pub fn ai_status(state: State<AppStateArc>) -> ml::AiTaggerStatus {
    let loaded = state.ml.try_lock().map(|g| g.is_some()).unwrap_or(false);
    ml::status(&state.config_dir, loaded)
}

#[tauri::command]
pub async fn ai_download_model(
    app: AppHandle,
    state: State<'_, AppStateArc>,
    session_id: String,
) -> Result<(), String> {
    let s = state.inner().clone();
    let rep = Reporter::new(app, session_id, "AI モデルをダウンロード".to_string());
    rep.start(None);
    rep.info("WD-Tagger v3 (ViT) をダウンロード中（合計 ~400MB）...");
    let result = ml::download_model(&s.http, &s.config_dir, |label, dl, total| {
        if let Some(t) = total {
            rep.progress(dl as usize, Some(t as usize));
        }
        if dl == total.unwrap_or(0) {
            rep.info(format!("完了: {}", label));
        }
    })
    .await;
    match result {
        Ok(()) => {
            rep.info("ダウンロード完了。AI タグ付けが利用可能になりました。");
            rep.done(0, 0, 0);
            Ok(())
        }
        Err(e) => {
            rep.error(format!("失敗: {}", e));
            rep.fail(e.to_string());
            Err(e.to_string())
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiTagRequest {
    pub session_id: String,
    pub item_ids: Option<Vec<i64>>,
    pub library_id: Option<i64>,
    pub limit: Option<i64>,
}

#[tauri::command]
pub async fn ai_tag_items(
    app: AppHandle,
    state: State<'_, AppStateArc>,
    req: AiTagRequest,
) -> Result<(), String> {
    let s = state.inner().clone();
    let rep = Reporter::new(app, req.session_id, "AI タグ付け".to_string());

    // Determine items
    let ids: Vec<i64> = match req.item_ids {
        Some(v) => v,
        None => db::list_items_without_ai_tags(
            &s.pool,
            req.library_id.or_else(|| s.active_library_id.read().clone()),
            req.limit.unwrap_or(200),
        )
        .map_err(err)?,
    };

    if ids.is_empty() {
        rep.start(Some(0));
        rep.info("対象アイテムなし");
        rep.done(0, 0, 0);
        return Ok(());
    }

    rep.start(Some(ids.len()));

    // Ensure session is loaded.
    {
        let mut guard = s.ml.lock().await;
        if guard.is_none() {
            rep.info("ONNX モデルをロード中（数秒〜十数秒かかります）...");
            let cfg = s.config_dir.clone();
            let load_result =
                tokio::task::spawn_blocking(move || ml::load_session(&cfg)).await;
            let loaded = match load_result {
                Ok(Ok(sess)) => sess,
                Ok(Err(e)) => {
                    rep.error(format!("モデルロード失敗: {}", e));
                    rep.fail(e.to_string());
                    return Err(e.to_string());
                }
                Err(join_err) => {
                    let msg = format!("モデルロード時にパニック: {}", join_err);
                    rep.error(msg.clone());
                    rep.fail(msg.clone());
                    return Err(msg);
                }
            };
            *guard = Some(loaded);
            rep.info("ロード完了");
        }
    }

    let mut added_total = 0usize;
    let mut failed = 0usize;

    for (i, item_id) in ids.iter().enumerate() {
        let item = match db::get_item(&s.pool, *item_id).map_err(err)? {
            Some(it) => it,
            None => {
                failed += 1;
                continue;
            }
        };
        if !(item.kind == "image" || item.kind == "gif") {
            rep.info(format!("スキップ #{} (kind={})", item.id, item.kind));
            continue;
        }
        let path_res = import::resolve_item_abs(&s, item.id, "file");
        let path = match path_res {
            Ok(p) => p,
            Err(e) => {
                rep.warn(format!("#{} パス解決失敗: {}", item.id, e));
                failed += 1;
                continue;
            }
        };
        rep.info(format!("解析中: #{} ({})", item.id, item.file_path));

        let s2 = s.clone();
        let path2 = path.clone();
        let id = item.id;
        let result = tokio::task::spawn_blocking(move || -> anyhow::Result<Vec<(String, f32)>> {
            let img = image::open(&path2)?;
            let mut g = s2.ml.blocking_lock();
            let session = g.as_mut().ok_or_else(|| anyhow::anyhow!("ml not loaded"))?;
            session.tag_image(&img)
        })
        .await
        .map_err(err)?;

        match result {
            Ok(tags) => {
                let mut added = 0usize;
                for (name, _) in tags.iter().take(40) {
                    let normalized = name.replace('_', " ");
                    let tag_id = db::ensure_tag(&s.pool, &normalized, "ai").map_err(err)?;
                    db::add_tag_to_item(&s.pool, id, tag_id).map_err(err)?;
                    added += 1;
                }
                added_total += added;
                rep.info(format!("#{}: {} 件のタグ", id, added));
            }
            Err(e) => {
                failed += 1;
                rep.warn(format!("#{} 失敗: {}", id, e));
            }
        }
        rep.progress(i + 1, Some(ids.len()));
    }

    rep.done(added_total, 0, failed);
    Ok(())
}

// ---------- CLIP semantic search ----------

#[tauri::command]
pub fn clip_status(state: State<AppStateArc>) -> clip::ClipStatus {
    let (loaded, text_dim) = match state.clip.try_lock() {
        Ok(g) => match g.as_ref() {
            Some(s) => (true, s.text_output_dim),
            None => (false, 0),
        },
        Err(_) => (false, 0),
    };
    let conn = match state.pool.get() {
        Ok(c) => c,
        Err(_) => return clip::status(&state.config_dir, loaded, 0, 0, text_dim),
    };
    let embedded: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM item_embeddings WHERE model = ?1",
            rusqlite::params![clip::MODEL_NAME],
            |r| r.get(0),
        )
        .unwrap_or(0);
    let images: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM items WHERE kind IN ('image', 'gif')",
            [],
            |r| r.get(0),
        )
        .unwrap_or(0);
    clip::status(&state.config_dir, loaded, embedded, images, text_dim)
}

#[tauri::command]
pub async fn clip_download_models(
    app: AppHandle,
    state: State<'_, AppStateArc>,
    session_id: String,
) -> Result<(), String> {
    let s = state.inner().clone();
    let rep = Reporter::new(app, session_id, "CLIP モデルをダウンロード".to_string());
    rep.start(None);
    rep.info("Xenova/clip-vit-base-patch32 を取得中（合計 ~500MB）...");
    let result = clip::download_models(&s.http, &s.config_dir, |label, dl, total| {
        if let Some(t) = total {
            rep.progress(dl as usize, Some(t as usize));
        }
        if dl == total.unwrap_or(0) {
            rep.info(format!("完了: {}", label));
        }
    })
    .await;
    match result {
        Ok(()) => {
            // Drop any cached session so the next call reloads with the freshly
            // downloaded files (dense projection, etc.).
            *s.clip.lock().await = None;
            *s.clip_probe_cache.lock().await = None;
            rep.info("CLIP セットアップ完了（次回検索時にリロード）");
            rep.done(0, 0, 0);
            Ok(())
        }
        Err(e) => {
            rep.error(format!("失敗: {}", e));
            rep.fail(e.to_string());
            Err(e.to_string())
        }
    }
}

#[tauri::command]
pub async fn clip_reload(state: State<'_, AppStateArc>) -> Result<(), String> {
    *state.clip.lock().await = None;
    *state.clip_probe_cache.lock().await = None;
    Ok(())
}

async fn ensure_clip_loaded(s: &AppStateArc, rep: &Reporter) -> Result<(), String> {
    let mut guard = s.clip.lock().await;
    if guard.is_some() {
        return Ok(());
    }
    rep.info("CLIP モデルをロード中（数秒）...");
    let cfg = s.config_dir.clone();
    let res = tokio::task::spawn_blocking(move || clip::load_session(&cfg)).await;
    match res {
        Ok(Ok(sess)) => {
            *guard = Some(sess);
            rep.info("CLIP ロード完了");
            Ok(())
        }
        Ok(Err(e)) => {
            rep.error(format!("CLIP ロード失敗: {}", e));
            rep.fail(e.to_string());
            Err(e.to_string())
        }
        Err(join_err) => {
            let msg = format!("CLIP パニック: {}", join_err);
            rep.error(msg.clone());
            rep.fail(msg.clone());
            Err(msg)
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipEmbedRequest {
    pub session_id: String,
    pub library_id: Option<i64>,
    pub limit: Option<i64>,
    pub item_ids: Option<Vec<i64>>,
    #[serde(default)]
    pub force: bool,
}

#[tauri::command]
pub fn clip_clear_embeddings(state: State<AppStateArc>) -> Result<i64, String> {
    let conn = state.pool.get().map_err(err)?;
    let n = conn
        .execute(
            "DELETE FROM item_embeddings WHERE model = ?1",
            rusqlite::params![clip::MODEL_NAME],
        )
        .map_err(err)?;
    Ok(n as i64)
}

#[tauri::command]
pub async fn clip_embed_items(
    app: AppHandle,
    state: State<'_, AppStateArc>,
    req: ClipEmbedRequest,
) -> Result<(), String> {
    let s = state.inner().clone();
    let rep = Reporter::new(app, req.session_id, "CLIP 埋め込み".to_string());

    let ids: Vec<i64> = match req.item_ids {
        Some(v) => v,
        None => {
            let conn = s.pool.get().map_err(err)?;
            let lib_id = req
                .library_id
                .or_else(|| s.active_library_id.read().clone());
            let limit = req.limit.unwrap_or(500);

            let rows: Vec<i64> = if req.force {
                if let Some(lid) = lib_id {
                    let mut stmt = conn
                        .prepare(
                            "SELECT i.id FROM items i WHERE i.kind IN ('image','gif') \
                             AND i.library_id = ?1 ORDER BY i.added_at DESC LIMIT ?2",
                        )
                        .map_err(err)?;
                    let it = stmt
                        .query_map(rusqlite::params![lid, limit], |r| r.get::<_, i64>(0))
                        .map_err(err)?;
                    it.collect::<Result<Vec<_>, _>>().map_err(err)?
                } else {
                    let mut stmt = conn
                        .prepare(
                            "SELECT i.id FROM items i WHERE i.kind IN ('image','gif') \
                             ORDER BY i.added_at DESC LIMIT ?1",
                        )
                        .map_err(err)?;
                    let it = stmt
                        .query_map(rusqlite::params![limit], |r| r.get::<_, i64>(0))
                        .map_err(err)?;
                    it.collect::<Result<Vec<_>, _>>().map_err(err)?
                }
            } else if let Some(lid) = lib_id {
                let mut stmt = conn
                    .prepare(
                        "SELECT i.id FROM items i \
                         LEFT JOIN item_embeddings e ON e.item_id = i.id AND e.model = ?1 \
                         WHERE e.item_id IS NULL AND i.kind IN ('image','gif') AND i.library_id = ?2 \
                         ORDER BY i.added_at DESC LIMIT ?3",
                    )
                    .map_err(err)?;
                let it = stmt
                    .query_map(rusqlite::params![clip::MODEL_NAME, lid, limit], |r| {
                        r.get::<_, i64>(0)
                    })
                    .map_err(err)?;
                it.collect::<Result<Vec<_>, _>>().map_err(err)?
            } else {
                let mut stmt = conn
                    .prepare(
                        "SELECT i.id FROM items i \
                         LEFT JOIN item_embeddings e ON e.item_id = i.id AND e.model = ?1 \
                         WHERE e.item_id IS NULL AND i.kind IN ('image','gif') \
                         ORDER BY i.added_at DESC LIMIT ?2",
                    )
                    .map_err(err)?;
                let it = stmt
                    .query_map(rusqlite::params![clip::MODEL_NAME, limit], |r| {
                        r.get::<_, i64>(0)
                    })
                    .map_err(err)?;
                it.collect::<Result<Vec<_>, _>>().map_err(err)?
            };
            rows
        }
    };

    if ids.is_empty() {
        rep.start(Some(0));
        rep.info("対象アイテムなし");
        rep.done(0, 0, 0);
        return Ok(());
    }
    rep.start(Some(ids.len()));
    ensure_clip_loaded(&s, &rep).await?;

    let mut added = 0usize;
    let mut failed = 0usize;
    for (i, item_id) in ids.iter().enumerate() {
        let item = match db::get_item(&s.pool, *item_id).map_err(err)? {
            Some(it) => it,
            None => {
                failed += 1;
                continue;
            }
        };
        if !(item.kind == "image" || item.kind == "gif") {
            continue;
        }
        let path = match import::resolve_item_abs(&s, item.id, "file") {
            Ok(p) => p,
            Err(e) => {
                rep.warn(format!("#{} パス解決失敗: {}", item.id, e));
                failed += 1;
                continue;
            }
        };
        let s2 = s.clone();
        let path2 = path.clone();
        let id = item.id;
        let result = tokio::task::spawn_blocking(move || -> anyhow::Result<Vec<f32>> {
            let img = image::open(&path2)?;
            let mut g = s2.clip.blocking_lock();
            let session = g
                .as_mut()
                .ok_or_else(|| anyhow::anyhow!("clip not loaded"))?;
            session.encode_image(&img)
        })
        .await
        .map_err(err)?;

        match result {
            Ok(emb) => {
                let bytes = clip::embedding_to_bytes(&emb);
                db::save_embedding(&s.pool, id, clip::MODEL_NAME, &bytes).map_err(err)?;
                added += 1;
            }
            Err(e) => {
                failed += 1;
                rep.warn(format!("#{} 失敗: {}", id, e));
            }
        }
        rep.progress(i + 1, Some(ids.len()));
    }
    rep.done(added, 0, failed);
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipSearchRequest {
    pub query: String,
    pub library_id: Option<i64>,
    pub limit: Option<usize>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipSearchHit {
    pub item: Item,
    pub score: f32,
}

#[tauri::command]
pub async fn clip_search(
    app: AppHandle,
    state: State<'_, AppStateArc>,
    req: ClipSearchRequest,
) -> Result<Vec<ClipSearchHit>, String> {
    let s = state.inner().clone();
    let q = req.query.trim().to_string();
    if q.is_empty() {
        return Ok(vec![]);
    }
    let session_id = format!("clip-search-{}", chrono::Utc::now().timestamp_millis());
    let rep = Reporter::new(app, session_id, format!("意味検索: {}", q));
    rep.start(None);
    ensure_clip_loaded(&s, &rep).await?;

    rep.info("クエリをエンコード...");
    let s2 = s.clone();
    let q_clone = q.clone();
    let q_emb = tokio::task::spawn_blocking(move || -> anyhow::Result<Vec<f32>> {
        let mut g = s2.clip.blocking_lock();
        let session = g
            .as_mut()
            .ok_or_else(|| anyhow::anyhow!("clip not loaded"))?;
        session.encode_text(&q_clone)
    })
    .await
    .map_err(err)?
    .map_err(err)?;

    rep.info("ベクトル比較中...");
    let all = db::list_all_embeddings(&s.pool, clip::MODEL_NAME).map_err(err)?;
    let mut scored: Vec<(i64, f32)> = all
        .iter()
        .map(|(id, bytes)| {
            let emb = clip::bytes_to_embedding(bytes);
            (*id, clip::cosine_similarity(&q_emb, &emb))
        })
        .collect();
    scored.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));

    let limit = req.limit.unwrap_or(200);
    let mut hits: Vec<ClipSearchHit> = Vec::new();
    for (id, score) in scored.iter().take(limit * 2) {
        if let Ok(Some(item)) = db::get_item(&s.pool, *id) {
            if let Some(lid) = req.library_id {
                if item.library_id != Some(lid) {
                    continue;
                }
            }
            hits.push(ClipSearchHit {
                item,
                score: *score,
            });
            if hits.len() >= limit {
                break;
            }
        }
    }
    rep.info(format!("{} 件のヒット", hits.len()));
    rep.done(hits.len(), 0, 0);
    Ok(hits)
}

// ---------- CLIP describe (zero-shot probe scoring) ----------

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipDescribeRequest {
    pub item_id: i64,
    pub probes: Option<Vec<String>>,
    pub limit: Option<usize>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipDescribeHit {
    pub probe: String,
    pub score: f32,
}

#[tauri::command]
pub async fn clip_describe(
    app: AppHandle,
    state: State<'_, AppStateArc>,
    req: ClipDescribeRequest,
) -> Result<Vec<ClipDescribeHit>, String> {
    let s = state.inner().clone();

    // Fetch the image embedding for this item.
    let conn = s.pool.get().map_err(err)?;
    let bytes: Option<Vec<u8>> = conn
        .query_row(
            "SELECT data FROM item_embeddings WHERE item_id = ?1 AND model = ?2",
            rusqlite::params![req.item_id, clip::MODEL_NAME],
            |r| r.get::<_, Vec<u8>>(0),
        )
        .ok();
    let bytes = bytes.ok_or_else(|| "この画像に CLIP 埋め込みがありません".to_string())?;
    let img_emb = clip::bytes_to_embedding(&bytes);
    drop(conn);

    let session_id = format!("clip-describe-{}", chrono::Utc::now().timestamp_millis());
    let rep = Reporter::new(app, session_id, "CLIP の解釈".to_string());
    rep.start(None);
    ensure_clip_loaded(&s, &rep).await?;

    // Determine probe set.
    let probes: Vec<String> = match req.probes {
        Some(v) if !v.is_empty() => v,
        _ => crate::probes::DEFAULT_PROBES
            .iter()
            .map(|s| s.to_string())
            .collect(),
    };

    // Encode all probes (using cache for the default set).
    let s2 = s.clone();
    let probes_for_blocking = probes.clone();
    let scored: Vec<(String, f32)> = tokio::task::spawn_blocking(move || -> anyhow::Result<Vec<(String, f32)>> {
        let mut clip_guard = s2.clip.blocking_lock();
        let session = clip_guard
            .as_mut()
            .ok_or_else(|| anyhow::anyhow!("clip not loaded"))?;
        let mut cache_guard = s2.clip_probe_cache.blocking_lock();
        let cache = cache_guard.get_or_insert_with(std::collections::HashMap::new);
        let mut out: Vec<(String, f32)> = Vec::with_capacity(probes_for_blocking.len());
        for p in probes_for_blocking.iter() {
            let emb = if let Some(e) = cache.get(p) {
                e.clone()
            } else {
                let e = session.encode_text(p)?;
                cache.insert(p.clone(), e.clone());
                e
            };
            let score = clip::cosine_similarity(&img_emb, &emb);
            out.push((p.clone(), score));
        }
        Ok(out)
    })
    .await
    .map_err(err)?
    .map_err(err)?;

    let mut sorted = scored;
    sorted.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
    let limit = req.limit.unwrap_or(20);
    let hits = sorted
        .into_iter()
        .take(limit)
        .map(|(probe, score)| ClipDescribeHit { probe, score })
        .collect::<Vec<_>>();
    rep.info(format!("解釈完了: {} 件", hits.len()));
    rep.done(hits.len(), 0, 0);
    Ok(hits)
}

fn walkdir(p: &std::path::Path) -> Vec<std::path::PathBuf> {
    let mut out = Vec::new();
    if let Ok(rd) = std::fs::read_dir(p) {
        for e in rd.flatten() {
            let path = e.path();
            if path.is_dir() {
                out.extend(walkdir(&path));
            } else if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
                let ext = ext.to_lowercase();
                if matches!(
                    ext.as_str(),
                    "jpg" | "jpeg" | "png" | "gif" | "webp" | "avif" | "bmp" | "mp4" | "webm" | "mov"
                ) {
                    out.push(path);
                }
            }
        }
    }
    out
}
