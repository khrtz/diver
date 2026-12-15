use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Library {
    pub id: i64,
    pub name: String,
    pub root_path: String,
    pub sort_order: i64,
    pub created_at: String,
    pub item_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Item {
    pub id: i64,
    pub hash: String,
    pub library_id: Option<i64>,
    pub file_path: String,
    pub thumb_path: Option<String>,
    pub mime: String,
    pub kind: String,
    pub width: Option<i64>,
    pub height: Option<i64>,
    pub size_bytes: i64,
    pub source_url: Option<String>,
    pub source_site: Option<String>,
    pub source_title: Option<String>,
    pub source_author: Option<String>,
    pub posted_at: Option<String>,
    pub added_at: String,
    pub deleted_at: Option<String>,
    pub folder_id: Option<i64>,
    pub is_favorite: bool,
    pub notes: Option<String>,
    pub tags: Vec<String>,
    pub ai_tags: Vec<String>,
    pub collections: Vec<i64>,
    pub embeddings: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Folder {
    pub id: i64,
    pub name: String,
    pub parent_id: Option<i64>,
    pub library_id: Option<i64>,
    pub sort_order: i64,
    pub created_at: String,
    pub item_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Collection {
    pub id: i64,
    pub name: String,
    pub parent_id: Option<i64>,
    pub created_at: String,
    pub item_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Tag {
    pub id: i64,
    pub name: String,
    pub color: Option<String>,
    pub source: String,
    pub item_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Board {
    pub id: i64,
    pub name: String,
    pub library_id: Option<i64>,
    pub parent_id: Option<i64>,
    pub created_at: String,
    pub updated_at: String,
    pub canvas_width: Option<f64>,
    pub canvas_height: Option<f64>,
    pub item_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BoardItem {
    pub board_id: i64,
    pub item_id: i64,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    pub rotation: f64,
    pub z_order: i64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ItemQuery {
    pub search: Option<String>,
    pub folder_id: Option<i64>,
    pub collection_id: Option<i64>,
    pub tag_id: Option<i64>,
    pub library_id: Option<i64>,
    pub is_favorite: Option<bool>,
    pub kind: Option<String>,
    pub source_site: Option<String>,
    pub source_author: Option<String>,
    /// "horizontal" | "vertical" | "square" — orientation filter.
    pub orientation: Option<String>,
    /// When true, the query returns ONLY trashed items (deleted_at IS NOT NULL).
    /// When false / absent, trashed items are excluded.
    pub in_trash: Option<bool>,
    pub limit: Option<i64>,
    pub offset: Option<i64>,
    pub sort: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SourceFacet {
    pub name: String,
    pub item_count: i64,
}

/// Persistent canvas state for one board. Mirrors the front-end's
/// `BoardMeta.bgColor / showGrid / gridSize / snapToGrid`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BoardSettings {
    pub board_id: i64,
    pub bg_color: Option<String>,
    pub show_grid: bool,
    pub grid_size: i64,
    pub snap_to_grid: bool,
    pub updated_at: String,
    pub version: i64,
}

/// One vector annotation on a board (sticky, text, shape, frame, group,
/// arrow, draw, stamp). The kind-specific fields live in `payload` as a
/// JSON blob so the schema doesn't have to grow per new annotation kind.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BoardAnnotationRow {
    pub board_id: i64,
    pub ann_id: String,
    pub kind: String,
    pub parent_id: Option<String>,
    pub z_order: i64,
    /// JSON-stringified annotation payload — caller parses with the
    /// `Annotation` discriminated union from `boardModel.ts`.
    pub payload: String,
    pub updated_at: String,
    pub version: i64,
}

/// Per-image board overlay (parentId, locked, hidden, label, crop) that
/// supplements `board_items`. Unlike annotations these are 1:1 keyed by
/// (board_id, item_id) to match `board_items`'s primary key.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BoardImageMetaRow {
    pub board_id: i64,
    pub item_id: i64,
    pub parent_id: Option<String>,
    pub locked: bool,
    pub hidden: bool,
    pub label: Option<String>,
    pub border_color: Option<String>,
    /// JSON-stringified `{x,y,w,h}` crop rect or null.
    pub crop: Option<String>,
    pub updated_at: String,
    pub version: i64,
}

/// Bundled view: every persistent piece of board meta in one round-trip.
/// Front-end treats this as a drop-in replacement for what used to live
/// in localStorage.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BoardMetaSnapshot {
    pub settings: BoardSettings,
    pub annotations: Vec<BoardAnnotationRow>,
    pub image_meta: Vec<BoardImageMetaRow>,
}

/// One entry in the append-only ops log. Insert-only; never updated.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BoardOp {
    pub op_id: String,
    pub board_id: i64,
    pub actor_id: String,
    pub seq: i64,
    pub lamport: i64,
    pub object_id: String,
    pub op_type: String,
    /// JSON-encoded patch payload — shape depends on `op_type`.
    pub patch: String,
    pub created_at: String,
}
