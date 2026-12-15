use anyhow::{Context, Result};
use r2d2::Pool;
use r2d2_sqlite::SqliteConnectionManager;
use rusqlite::{params, params_from_iter, types::Value, OptionalExtension, Row};
use std::path::Path;

use crate::models::{Board, BoardItem, Collection, Folder, Item, ItemQuery, Library, Tag};

pub type DbPool = Pool<SqliteConnectionManager>;

pub fn open_pool(db_path: &Path) -> Result<DbPool> {
    if let Some(parent) = db_path.parent() {
        std::fs::create_dir_all(parent).ok();
    }
    let manager = SqliteConnectionManager::file(db_path).with_init(|c| {
        c.execute_batch(
            "PRAGMA journal_mode=WAL;
             PRAGMA synchronous=NORMAL;
             PRAGMA foreign_keys=ON;
             PRAGMA temp_store=MEMORY;",
        )
    });
    let pool = Pool::builder()
        .max_size(8)
        .build(manager)
        .context("build pool")?;
    migrate(&pool)?;
    Ok(pool)
}

fn migrate(pool: &DbPool) -> Result<()> {
    let mut conn = pool.get()?;
    conn.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS folders (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            parent_id INTEGER,
            sort_order INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            FOREIGN KEY(parent_id) REFERENCES folders(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_folders_parent ON folders(parent_id);

        CREATE TABLE IF NOT EXISTS collections (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL UNIQUE,
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS tags (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL UNIQUE,
            color TEXT,
            source TEXT NOT NULL DEFAULT 'manual'
        );

        CREATE TABLE IF NOT EXISTS items (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            hash TEXT NOT NULL UNIQUE,
            file_path TEXT NOT NULL,
            thumb_path TEXT,
            mime TEXT NOT NULL,
            kind TEXT NOT NULL,
            width INTEGER,
            height INTEGER,
            size_bytes INTEGER NOT NULL,
            source_url TEXT,
            source_site TEXT,
            source_title TEXT,
            source_author TEXT,
            posted_at TEXT,
            added_at TEXT NOT NULL,
            folder_id INTEGER,
            is_favorite INTEGER NOT NULL DEFAULT 0,
            notes TEXT,
            FOREIGN KEY(folder_id) REFERENCES folders(id) ON DELETE SET NULL
        );
        CREATE INDEX IF NOT EXISTS idx_items_added ON items(added_at DESC);
        CREATE INDEX IF NOT EXISTS idx_items_folder ON items(folder_id);
        CREATE INDEX IF NOT EXISTS idx_items_fav ON items(is_favorite);

        CREATE TABLE IF NOT EXISTS item_tags (
            item_id INTEGER NOT NULL,
            tag_id INTEGER NOT NULL,
            PRIMARY KEY(item_id, tag_id),
            FOREIGN KEY(item_id) REFERENCES items(id) ON DELETE CASCADE,
            FOREIGN KEY(tag_id) REFERENCES tags(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_item_tags_tag ON item_tags(tag_id);

        CREATE TABLE IF NOT EXISTS item_collections (
            item_id INTEGER NOT NULL,
            collection_id INTEGER NOT NULL,
            PRIMARY KEY(item_id, collection_id),
            FOREIGN KEY(item_id) REFERENCES items(id) ON DELETE CASCADE,
            FOREIGN KEY(collection_id) REFERENCES collections(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_item_coll_coll ON item_collections(collection_id);

        CREATE VIRTUAL TABLE IF NOT EXISTS items_fts USING fts5(
            title, author, notes, source_url, content=''
        );

        CREATE TABLE IF NOT EXISTS libraries (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            root_path TEXT NOT NULL UNIQUE,
            sort_order INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_libraries_sort ON libraries(sort_order);

        CREATE TABLE IF NOT EXISTS item_embeddings (
            item_id INTEGER PRIMARY KEY,
            model TEXT NOT NULL,
            data BLOB NOT NULL,
            FOREIGN KEY(item_id) REFERENCES items(id) ON DELETE CASCADE
        );
        "#,
    )?;

    // Add items.library_id if missing.
    add_column_if_missing(&conn, "items", "library_id", "INTEGER REFERENCES libraries(id) ON DELETE SET NULL")?;
    conn.execute_batch("CREATE INDEX IF NOT EXISTS idx_items_library ON items(library_id);")?;

    // Add folders.library_id if missing — folders are now per-library.
    add_column_if_missing(&conn, "folders", "library_id", "INTEGER REFERENCES libraries(id) ON DELETE CASCADE")?;
    conn.execute_batch("CREATE INDEX IF NOT EXISTS idx_folders_library ON folders(library_id);")?;

    // Collection hierarchy via parent_id (folders already had this).
    add_column_if_missing(&conn, "collections", "parent_id", "INTEGER REFERENCES collections(id) ON DELETE CASCADE")?;
    conn.execute_batch("CREATE INDEX IF NOT EXISTS idx_collections_parent ON collections(parent_id);")?;

    // Perceptual hash for duplicate detection. NULL until backfilled.
    add_column_if_missing(&conn, "items", "phash", "INTEGER")?;
    conn.execute_batch("CREATE INDEX IF NOT EXISTS idx_items_phash ON items(phash);")?;

    // Soft-delete (Trash). NULL = not deleted, RFC3339 timestamp = trashed at.
    // Empty Trash physically removes the row + the file on disk.
    add_column_if_missing(&conn, "items", "deleted_at", "TEXT")?;
    conn.execute_batch("CREATE INDEX IF NOT EXISTS idx_items_deleted ON items(deleted_at);")?;


    // Boards — PureRef-style free-form canvases. Library-scoped (matches folders).
    // rotation column is reserved for the deferred rotation handle feature.
    conn.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS boards (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            library_id INTEGER,
            parent_id INTEGER,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            canvas_width REAL,
            canvas_height REAL,
            FOREIGN KEY(library_id) REFERENCES libraries(id) ON DELETE CASCADE,
            FOREIGN KEY(parent_id) REFERENCES boards(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_boards_library ON boards(library_id);
        CREATE INDEX IF NOT EXISTS idx_boards_parent  ON boards(parent_id);

        CREATE TABLE IF NOT EXISTS board_items (
            board_id INTEGER NOT NULL,
            item_id  INTEGER NOT NULL,
            x        REAL NOT NULL,
            y        REAL NOT NULL,
            width    REAL NOT NULL,
            height   REAL NOT NULL,
            rotation REAL NOT NULL DEFAULT 0,
            z_order  INTEGER NOT NULL,
            created_at TEXT NOT NULL,
            PRIMARY KEY(board_id, item_id),
            FOREIGN KEY(board_id) REFERENCES boards(id) ON DELETE CASCADE,
            FOREIGN KEY(item_id)  REFERENCES items(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_board_items_board ON board_items(board_id);
        CREATE INDEX IF NOT EXISTS idx_board_items_item  ON board_items(item_id);

        -- Board meta lives in three tables so that ops-log replication
        -- (collab phase 2) can target one row at a time without rewriting
        -- a giant blob:
        --   board_settings      — per-board canvas state (bg, grid)
        --   board_annotations   — vector annotations (sticky/text/shape/...)
        --   board_image_meta    — image-placement supplements (parent, lock,
        --                         hidden, label, crop)
        -- Each row gets a `version` + `updated_at` + `updated_by` so future
        -- conflict resolution has the data it needs.
        CREATE TABLE IF NOT EXISTS board_settings (
            board_id INTEGER PRIMARY KEY,
            bg_color TEXT,
            show_grid INTEGER NOT NULL DEFAULT 0,
            grid_size INTEGER NOT NULL DEFAULT 32,
            snap_to_grid INTEGER NOT NULL DEFAULT 0,
            updated_at TEXT NOT NULL,
            updated_by TEXT,
            version INTEGER NOT NULL DEFAULT 1,
            FOREIGN KEY(board_id) REFERENCES boards(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS board_annotations (
            board_id INTEGER NOT NULL,
            ann_id   TEXT NOT NULL,
            kind     TEXT NOT NULL,
            parent_id TEXT,
            z_order  INTEGER NOT NULL,
            payload  TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            updated_by TEXT,
            version INTEGER NOT NULL DEFAULT 1,
            deleted_at TEXT,
            PRIMARY KEY(board_id, ann_id),
            FOREIGN KEY(board_id) REFERENCES boards(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_board_anns_board ON board_annotations(board_id);
        CREATE INDEX IF NOT EXISTS idx_board_anns_parent ON board_annotations(parent_id);

        CREATE TABLE IF NOT EXISTS board_image_meta (
            board_id INTEGER NOT NULL,
            item_id  INTEGER NOT NULL,
            parent_id TEXT,
            locked   INTEGER NOT NULL DEFAULT 0,
            hidden   INTEGER NOT NULL DEFAULT 0,
            label    TEXT,
            border_color TEXT,
            crop     TEXT,
            updated_at TEXT NOT NULL,
            updated_by TEXT,
            version INTEGER NOT NULL DEFAULT 1,
            PRIMARY KEY(board_id, item_id),
            FOREIGN KEY(board_id) REFERENCES boards(id) ON DELETE CASCADE,
            FOREIGN KEY(item_id)  REFERENCES items(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_board_img_meta_board ON board_image_meta(board_id);

        -- Ops log — append-only event stream for collab phase 2. Inserted
        -- alongside any meta mutation. Consumers replay or stream this to
        -- peers. Compaction/snapshotting comes later.
        CREATE TABLE IF NOT EXISTS board_ops (
            op_id    TEXT PRIMARY KEY,
            board_id INTEGER NOT NULL,
            actor_id TEXT NOT NULL,
            seq      INTEGER NOT NULL,
            lamport  INTEGER NOT NULL,
            object_id TEXT NOT NULL,
            op_type  TEXT NOT NULL,
            patch    TEXT NOT NULL,
            created_at TEXT NOT NULL,
            FOREIGN KEY(board_id) REFERENCES boards(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_board_ops_board ON board_ops(board_id, lamport);
        CREATE INDEX IF NOT EXISTS idx_board_ops_actor ON board_ops(board_id, actor_id, seq);
        "#,
    )?;

    // Backfill: if no libraries yet but a legacy storage_root setting exists,
    // create a default library and migrate items into it.
    let lib_count: i64 = conn.query_row("SELECT COUNT(*) FROM libraries", [], |r| r.get(0))?;
    if lib_count == 0 {
        if let Some(root) = get_setting_inner(&conn, "storage_root")? {
            let now = chrono::Utc::now().to_rfc3339();
            conn.execute(
                "INSERT INTO libraries(name, root_path, sort_order, created_at) VALUES('Default', ?1, 0, ?2)",
                params![root, now],
            )?;
            let lid = conn.last_insert_rowid();
            conn.execute("UPDATE items SET library_id = ?1 WHERE library_id IS NULL", params![lid])?;
            conn.execute("UPDATE folders SET library_id = ?1 WHERE library_id IS NULL", params![lid])?;
            conn.execute(
                "INSERT INTO settings(key, value) VALUES('active_library_id', ?1)
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                params![lid.to_string()],
            )?;
        }
    }

    let _ = &mut conn;
    Ok(())
}

fn add_column_if_missing(conn: &rusqlite::Connection, table: &str, col: &str, decl: &str) -> Result<()> {
    let cnt: i64 = conn.query_row(
        &format!("SELECT COUNT(*) FROM pragma_table_info('{}') WHERE name = ?", table),
        params![col],
        |r| r.get(0),
    )?;
    if cnt == 0 {
        conn.execute(&format!("ALTER TABLE {} ADD COLUMN {} {}", table, col, decl), [])?;
    }
    Ok(())
}

fn get_setting_inner(conn: &rusqlite::Connection, key: &str) -> Result<Option<String>> {
    let r = conn
        .query_row(
            "SELECT value FROM settings WHERE key = ?1",
            params![key],
            |row| row.get::<_, String>(0),
        )
        .ok();
    Ok(r)
}

// ---- settings ----

pub fn get_setting(pool: &DbPool, key: &str) -> Result<Option<String>> {
    let conn = pool.get()?;
    let r = conn
        .query_row(
            "SELECT value FROM settings WHERE key = ?1",
            params![key],
            |row| row.get::<_, String>(0),
        )
        .ok();
    Ok(r)
}

pub fn set_setting(pool: &DbPool, key: &str, value: &str) -> Result<()> {
    let conn = pool.get()?;
    conn.execute(
        "INSERT INTO settings(key, value) VALUES(?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![key, value],
    )?;
    Ok(())
}

// ---- libraries ----

pub fn list_libraries(pool: &DbPool) -> Result<Vec<Library>> {
    let conn = pool.get()?;
    let mut stmt = conn.prepare(
        "SELECT l.id, l.name, l.root_path, l.sort_order, l.created_at,
                (SELECT COUNT(*) FROM items i WHERE i.library_id = l.id) AS item_count
         FROM libraries l
         ORDER BY l.sort_order, l.created_at",
    )?;
    let rows = stmt
        .query_map([], |row| {
            Ok(Library {
                id: row.get(0)?,
                name: row.get(1)?,
                root_path: row.get(2)?,
                sort_order: row.get(3)?,
                created_at: row.get(4)?,
                item_count: row.get(5)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

pub fn create_library(pool: &DbPool, name: &str, root_path: &str) -> Result<i64> {
    let conn = pool.get()?;
    let now = chrono::Utc::now().to_rfc3339();
    conn.execute(
        "INSERT INTO libraries(name, root_path, created_at) VALUES(?1, ?2, ?3)",
        params![name, root_path, now],
    )?;
    Ok(conn.last_insert_rowid())
}

pub fn rename_library(pool: &DbPool, id: i64, name: &str) -> Result<()> {
    let conn = pool.get()?;
    conn.execute(
        "UPDATE libraries SET name = ?1 WHERE id = ?2",
        params![name, id],
    )?;
    Ok(())
}

pub fn delete_library(pool: &DbPool, id: i64) -> Result<()> {
    let conn = pool.get()?;
    conn.execute("DELETE FROM libraries WHERE id = ?1", params![id])?;
    Ok(())
}

// ---- folders ----

pub fn list_folders(pool: &DbPool, library_id: Option<i64>) -> Result<Vec<Folder>> {
    let conn = pool.get()?;
    let mut stmt = if library_id.is_some() {
        conn.prepare(
            "SELECT f.id, f.name, f.parent_id, f.library_id, f.sort_order, f.created_at,
                    (SELECT COUNT(*) FROM items i WHERE i.folder_id = f.id) AS item_count
             FROM folders f
             WHERE f.library_id = ?1
             ORDER BY f.sort_order, f.name",
        )?
    } else {
        conn.prepare(
            "SELECT f.id, f.name, f.parent_id, f.library_id, f.sort_order, f.created_at,
                    (SELECT COUNT(*) FROM items i WHERE i.folder_id = f.id) AS item_count
             FROM folders f
             ORDER BY f.sort_order, f.name",
        )?
    };
    let map = |row: &Row| {
        Ok(Folder {
            id: row.get(0)?,
            name: row.get(1)?,
            parent_id: row.get(2)?,
            library_id: row.get(3)?,
            sort_order: row.get(4)?,
            created_at: row.get(5)?,
            item_count: row.get(6)?,
        })
    };
    let rows: Vec<Folder> = if let Some(lid) = library_id {
        stmt.query_map(params![lid], map)?
            .collect::<Result<Vec<_>, _>>()?
    } else {
        stmt.query_map([], map)?.collect::<Result<Vec<_>, _>>()?
    };
    Ok(rows)
}

/// Direct child folders of `parent_id` (None = top-level for the library).
/// Used by ExplorerView to render a folder grid above the items grid.
pub fn list_subfolders(
    pool: &DbPool,
    library_id: Option<i64>,
    parent_id: Option<i64>,
) -> Result<Vec<Folder>> {
    let conn = pool.get()?;
    let mut sql = String::from(
        "SELECT f.id, f.name, f.parent_id, f.library_id, f.sort_order, f.created_at,
                (SELECT COUNT(*) FROM items i WHERE i.folder_id = f.id) AS item_count
         FROM folders f
         WHERE 1=1",
    );
    let mut binds: Vec<Value> = Vec::new();
    if let Some(lid) = library_id {
        sql.push_str(" AND f.library_id = ?");
        binds.push(Value::Integer(lid));
    }
    if let Some(pid) = parent_id {
        sql.push_str(" AND f.parent_id = ?");
        binds.push(Value::Integer(pid));
    } else {
        sql.push_str(" AND f.parent_id IS NULL");
    }
    sql.push_str(" ORDER BY f.sort_order, f.name");
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt
        .query_map(params_from_iter(binds.iter()), |row| {
            Ok(Folder {
                id: row.get(0)?,
                name: row.get(1)?,
                parent_id: row.get(2)?,
                library_id: row.get(3)?,
                sort_order: row.get(4)?,
                created_at: row.get(5)?,
                item_count: row.get(6)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

/// Up to N most-recent items inside a folder, used to render the folder card
/// collage in the Explorer view. Returns thumb paths; resolution to absolute
/// asset URLs happens on the frontend via the existing item asset helper.
pub fn folder_collage_items(pool: &DbPool, folder_id: i64, limit: i64) -> Result<Vec<i64>> {
    let conn = pool.get()?;
    let mut stmt = conn.prepare(
        "SELECT id FROM items
         WHERE folder_id = ?1 AND deleted_at IS NULL
         ORDER BY added_at DESC
         LIMIT ?2",
    )?;
    let rows = stmt
        .query_map(params![folder_id, limit], |row| row.get::<_, i64>(0))?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

pub fn create_folder(
    pool: &DbPool,
    name: &str,
    parent_id: Option<i64>,
    library_id: Option<i64>,
) -> Result<i64> {
    let conn = pool.get()?;
    let now = chrono::Utc::now().to_rfc3339();
    conn.execute(
        "INSERT INTO folders(name, parent_id, library_id, created_at) VALUES(?1, ?2, ?3, ?4)",
        params![name, parent_id, library_id, now],
    )?;
    Ok(conn.last_insert_rowid())
}

pub fn rename_folder(pool: &DbPool, id: i64, name: &str) -> Result<()> {
    let conn = pool.get()?;
    conn.execute(
        "UPDATE folders SET name = ?1 WHERE id = ?2",
        params![name, id],
    )?;
    Ok(())
}

pub fn set_folder_parent(pool: &DbPool, id: i64, parent_id: Option<i64>) -> Result<()> {
    let conn = pool.get()?;
    conn.execute(
        "UPDATE folders SET parent_id = ?1 WHERE id = ?2",
        params![parent_id, id],
    )?;
    Ok(())
}

pub fn delete_folder(pool: &DbPool, id: i64) -> Result<()> {
    let conn = pool.get()?;
    conn.execute("DELETE FROM folders WHERE id = ?1", params![id])?;
    Ok(())
}

// ---- collections ----

pub fn list_collections(pool: &DbPool) -> Result<Vec<Collection>> {
    let conn = pool.get()?;
    let mut stmt = conn.prepare(
        "SELECT c.id, c.name, c.parent_id, c.created_at,
                (SELECT COUNT(*) FROM item_collections ic WHERE ic.collection_id = c.id) AS item_count
         FROM collections c ORDER BY c.name",
    )?;
    let rows = stmt
        .query_map([], |row| {
            Ok(Collection {
                id: row.get(0)?,
                name: row.get(1)?,
                parent_id: row.get(2)?,
                created_at: row.get(3)?,
                item_count: row.get(4)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

pub fn create_collection(pool: &DbPool, name: &str, parent_id: Option<i64>) -> Result<i64> {
    let conn = pool.get()?;
    let now = chrono::Utc::now().to_rfc3339();
    conn.execute(
        "INSERT INTO collections(name, parent_id, created_at) VALUES(?1, ?2, ?3)
         ON CONFLICT(name) DO NOTHING",
        params![name, parent_id, now],
    )?;
    let id: i64 = conn.query_row(
        "SELECT id FROM collections WHERE name = ?1",
        params![name],
        |r| r.get(0),
    )?;
    Ok(id)
}

pub fn rename_collection(pool: &DbPool, id: i64, name: &str) -> Result<()> {
    let conn = pool.get()?;
    conn.execute(
        "UPDATE collections SET name = ?1 WHERE id = ?2",
        params![name, id],
    )?;
    Ok(())
}

pub fn set_collection_parent(pool: &DbPool, id: i64, parent_id: Option<i64>) -> Result<()> {
    let conn = pool.get()?;
    conn.execute(
        "UPDATE collections SET parent_id = ?1 WHERE id = ?2",
        params![parent_id, id],
    )?;
    Ok(())
}

pub fn delete_collection(pool: &DbPool, id: i64) -> Result<()> {
    let conn = pool.get()?;
    conn.execute("DELETE FROM collections WHERE id = ?1", params![id])?;
    Ok(())
}

pub fn add_item_to_collection(pool: &DbPool, item_id: i64, collection_id: i64) -> Result<()> {
    let conn = pool.get()?;
    conn.execute(
        "INSERT OR IGNORE INTO item_collections(item_id, collection_id) VALUES(?1, ?2)",
        params![item_id, collection_id],
    )?;
    Ok(())
}

pub fn remove_item_from_collection(pool: &DbPool, item_id: i64, collection_id: i64) -> Result<()> {
    let conn = pool.get()?;
    conn.execute(
        "DELETE FROM item_collections WHERE item_id = ?1 AND collection_id = ?2",
        params![item_id, collection_id],
    )?;
    Ok(())
}

// ---- boards ----

pub fn list_boards(pool: &DbPool, library_id: Option<i64>) -> Result<Vec<Board>> {
    let conn = pool.get()?;
    let mut stmt = if library_id.is_some() {
        conn.prepare(
            "SELECT b.id, b.name, b.library_id, b.parent_id, b.created_at, b.updated_at,
                    b.canvas_width, b.canvas_height,
                    (SELECT COUNT(*) FROM board_items bi WHERE bi.board_id = b.id) AS item_count
             FROM boards b
             WHERE b.library_id = ?1
             ORDER BY b.name",
        )?
    } else {
        conn.prepare(
            "SELECT b.id, b.name, b.library_id, b.parent_id, b.created_at, b.updated_at,
                    b.canvas_width, b.canvas_height,
                    (SELECT COUNT(*) FROM board_items bi WHERE bi.board_id = b.id) AS item_count
             FROM boards b
             ORDER BY b.name",
        )?
    };
    let map = |row: &Row| {
        Ok(Board {
            id: row.get(0)?,
            name: row.get(1)?,
            library_id: row.get(2)?,
            parent_id: row.get(3)?,
            created_at: row.get(4)?,
            updated_at: row.get(5)?,
            canvas_width: row.get(6)?,
            canvas_height: row.get(7)?,
            item_count: row.get(8)?,
        })
    };
    let rows: Vec<Board> = if let Some(lid) = library_id {
        stmt.query_map(params![lid], map)?
            .collect::<Result<Vec<_>, _>>()?
    } else {
        stmt.query_map([], map)?.collect::<Result<Vec<_>, _>>()?
    };
    Ok(rows)
}

pub fn create_board(
    pool: &DbPool,
    name: &str,
    library_id: Option<i64>,
    parent_id: Option<i64>,
) -> Result<i64> {
    let conn = pool.get()?;
    let now = chrono::Utc::now().to_rfc3339();
    conn.execute(
        "INSERT INTO boards(name, library_id, parent_id, created_at, updated_at)
         VALUES(?1, ?2, ?3, ?4, ?4)",
        params![name, library_id, parent_id, now],
    )?;
    Ok(conn.last_insert_rowid())
}

pub fn rename_board(pool: &DbPool, id: i64, name: &str) -> Result<()> {
    let conn = pool.get()?;
    let now = chrono::Utc::now().to_rfc3339();
    conn.execute(
        "UPDATE boards SET name = ?1, updated_at = ?2 WHERE id = ?3",
        params![name, now, id],
    )?;
    Ok(())
}

pub fn set_board_parent(pool: &DbPool, id: i64, parent_id: Option<i64>) -> Result<()> {
    let conn = pool.get()?;
    let now = chrono::Utc::now().to_rfc3339();
    conn.execute(
        "UPDATE boards SET parent_id = ?1, updated_at = ?2 WHERE id = ?3",
        params![parent_id, now, id],
    )?;
    Ok(())
}

pub fn delete_board(pool: &DbPool, id: i64) -> Result<()> {
    let conn = pool.get()?;
    conn.execute("DELETE FROM boards WHERE id = ?1", params![id])?;
    Ok(())
}

pub fn get_board_items(pool: &DbPool, board_id: i64) -> Result<Vec<BoardItem>> {
    let conn = pool.get()?;
    let mut stmt = conn.prepare(
        "SELECT board_id, item_id, x, y, width, height, rotation, z_order
         FROM board_items WHERE board_id = ?1
         ORDER BY z_order ASC",
    )?;
    let rows = stmt
        .query_map(params![board_id], |row| {
            Ok(BoardItem {
                board_id: row.get(0)?,
                item_id: row.get(1)?,
                x: row.get(2)?,
                y: row.get(3)?,
                width: row.get(4)?,
                height: row.get(5)?,
                rotation: row.get(6)?,
                z_order: row.get(7)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

#[allow(clippy::too_many_arguments)]
pub fn add_item_to_board(
    pool: &DbPool,
    board_id: i64,
    item_id: i64,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    z_order: i64,
) -> Result<()> {
    let conn = pool.get()?;
    let now = chrono::Utc::now().to_rfc3339();
    conn.execute(
        "INSERT INTO board_items(board_id, item_id, x, y, width, height, rotation, z_order, created_at)
         VALUES(?1, ?2, ?3, ?4, ?5, ?6, 0, ?7, ?8)
         ON CONFLICT(board_id, item_id) DO NOTHING",
        params![board_id, item_id, x, y, width, height, z_order, now],
    )?;
    conn.execute(
        "UPDATE boards SET updated_at = ?1 WHERE id = ?2",
        params![now, board_id],
    )?;
    Ok(())
}

#[allow(clippy::too_many_arguments)]
pub fn update_board_item(
    pool: &DbPool,
    board_id: i64,
    item_id: i64,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    rotation: f64,
    z_order: i64,
) -> Result<()> {
    let conn = pool.get()?;
    conn.execute(
        "UPDATE board_items SET x = ?3, y = ?4, width = ?5, height = ?6, rotation = ?7, z_order = ?8
         WHERE board_id = ?1 AND item_id = ?2",
        params![board_id, item_id, x, y, width, height, rotation, z_order],
    )?;
    let now = chrono::Utc::now().to_rfc3339();
    conn.execute(
        "UPDATE boards SET updated_at = ?1 WHERE id = ?2",
        params![now, board_id],
    )?;
    Ok(())
}

pub fn remove_item_from_board(pool: &DbPool, board_id: i64, item_id: i64) -> Result<()> {
    let conn = pool.get()?;
    conn.execute(
        "DELETE FROM board_items WHERE board_id = ?1 AND item_id = ?2",
        params![board_id, item_id],
    )?;
    let now = chrono::Utc::now().to_rfc3339();
    conn.execute(
        "UPDATE boards SET updated_at = ?1 WHERE id = ?2",
        params![now, board_id],
    )?;
    Ok(())
}

// ----------------------------------------------------- board meta (phase 1)
//
// Snapshot read & write for the per-board annotations / image meta /
// canvas settings. The front-end calls `get_board_meta` once on board
// open to populate state, then issues granular `upsert_*` calls on each
// edit. Writes are tiny (one row each) so SQLite holds them under the
// 5ms budget even on spinning disks.
//
// `updated_by` defaults to the calling actor's ID — when collab phase 2
// lands, the front-end will pass it explicitly. Until then we leave it
// NULL.

pub fn get_board_meta(pool: &DbPool, board_id: i64) -> Result<crate::models::BoardMetaSnapshot> {
    let conn = pool.get()?;
    let settings = conn
        .query_row(
            "SELECT board_id, bg_color, show_grid, grid_size, snap_to_grid, updated_at, version
             FROM board_settings WHERE board_id = ?1",
            params![board_id],
            |row| {
                Ok(crate::models::BoardSettings {
                    board_id: row.get(0)?,
                    bg_color: row.get(1)?,
                    show_grid: row.get::<_, i64>(2)? != 0,
                    grid_size: row.get(3)?,
                    snap_to_grid: row.get::<_, i64>(4)? != 0,
                    updated_at: row.get(5)?,
                    version: row.get(6)?,
                })
            },
        )
        .optional()?
        .unwrap_or_else(|| crate::models::BoardSettings {
            board_id,
            bg_color: None,
            show_grid: false,
            grid_size: 32,
            snap_to_grid: false,
            updated_at: chrono::Utc::now().to_rfc3339(),
            version: 1,
        });

    let mut stmt = conn.prepare(
        "SELECT board_id, ann_id, kind, parent_id, z_order, payload, updated_at, version
         FROM board_annotations
         WHERE board_id = ?1 AND deleted_at IS NULL
         ORDER BY z_order ASC",
    )?;
    let annotations = stmt
        .query_map(params![board_id], |row| {
            Ok(crate::models::BoardAnnotationRow {
                board_id: row.get(0)?,
                ann_id: row.get(1)?,
                kind: row.get(2)?,
                parent_id: row.get(3)?,
                z_order: row.get(4)?,
                payload: row.get(5)?,
                updated_at: row.get(6)?,
                version: row.get(7)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    let mut stmt2 = conn.prepare(
        "SELECT board_id, item_id, parent_id, locked, hidden, label, border_color, crop, updated_at, version
         FROM board_image_meta WHERE board_id = ?1",
    )?;
    let image_meta = stmt2
        .query_map(params![board_id], |row| {
            Ok(crate::models::BoardImageMetaRow {
                board_id: row.get(0)?,
                item_id: row.get(1)?,
                parent_id: row.get(2)?,
                locked: row.get::<_, i64>(3)? != 0,
                hidden: row.get::<_, i64>(4)? != 0,
                label: row.get(5)?,
                border_color: row.get(6)?,
                crop: row.get(7)?,
                updated_at: row.get(8)?,
                version: row.get(9)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;

    Ok(crate::models::BoardMetaSnapshot {
        settings,
        annotations,
        image_meta,
    })
}

pub fn upsert_board_settings(
    pool: &DbPool,
    s: &crate::models::BoardSettings,
    actor_id: Option<&str>,
) -> Result<()> {
    let conn = pool.get()?;
    conn.execute(
        "INSERT INTO board_settings(board_id, bg_color, show_grid, grid_size, snap_to_grid, updated_at, updated_by, version)
         VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, 1)
         ON CONFLICT(board_id) DO UPDATE SET
            bg_color = excluded.bg_color,
            show_grid = excluded.show_grid,
            grid_size = excluded.grid_size,
            snap_to_grid = excluded.snap_to_grid,
            updated_at = excluded.updated_at,
            updated_by = excluded.updated_by,
            version = board_settings.version + 1",
        params![
            s.board_id,
            s.bg_color,
            s.show_grid as i64,
            s.grid_size,
            s.snap_to_grid as i64,
            s.updated_at,
            actor_id,
        ],
    )?;
    Ok(())
}

pub fn upsert_board_annotation(
    pool: &DbPool,
    a: &crate::models::BoardAnnotationRow,
    actor_id: Option<&str>,
) -> Result<()> {
    let conn = pool.get()?;
    conn.execute(
        "INSERT INTO board_annotations(board_id, ann_id, kind, parent_id, z_order, payload, updated_at, updated_by, version, deleted_at)
         VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 1, NULL)
         ON CONFLICT(board_id, ann_id) DO UPDATE SET
            kind = excluded.kind,
            parent_id = excluded.parent_id,
            z_order = excluded.z_order,
            payload = excluded.payload,
            updated_at = excluded.updated_at,
            updated_by = excluded.updated_by,
            version = board_annotations.version + 1,
            deleted_at = NULL",
        params![
            a.board_id,
            a.ann_id,
            a.kind,
            a.parent_id,
            a.z_order,
            a.payload,
            a.updated_at,
            actor_id,
        ],
    )?;
    Ok(())
}

pub fn delete_board_annotation(
    pool: &DbPool,
    board_id: i64,
    ann_id: &str,
) -> Result<()> {
    let conn = pool.get()?;
    let now = chrono::Utc::now().to_rfc3339();
    // Soft-delete: mark deleted_at so collab replicas can replay the
    // tombstone without losing history. A future GC pass can reap rows
    // older than the snapshot horizon.
    conn.execute(
        "UPDATE board_annotations SET deleted_at = ?1, updated_at = ?1, version = version + 1
         WHERE board_id = ?2 AND ann_id = ?3",
        params![now, board_id, ann_id],
    )?;
    Ok(())
}

pub fn upsert_board_image_meta(
    pool: &DbPool,
    m: &crate::models::BoardImageMetaRow,
    actor_id: Option<&str>,
) -> Result<()> {
    let conn = pool.get()?;
    conn.execute(
        "INSERT INTO board_image_meta(board_id, item_id, parent_id, locked, hidden, label, border_color, crop, updated_at, updated_by, version)
         VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 1)
         ON CONFLICT(board_id, item_id) DO UPDATE SET
            parent_id = excluded.parent_id,
            locked = excluded.locked,
            hidden = excluded.hidden,
            label = excluded.label,
            border_color = excluded.border_color,
            crop = excluded.crop,
            updated_at = excluded.updated_at,
            updated_by = excluded.updated_by,
            version = board_image_meta.version + 1",
        params![
            m.board_id,
            m.item_id,
            m.parent_id,
            m.locked as i64,
            m.hidden as i64,
            m.label,
            m.border_color,
            m.crop,
            m.updated_at,
            actor_id,
        ],
    )?;
    Ok(())
}

// --------------------------------------------------------- ops log (phase 2)

pub fn append_board_op(pool: &DbPool, op: &crate::models::BoardOp) -> Result<()> {
    let conn = pool.get()?;
    conn.execute(
        "INSERT INTO board_ops(op_id, board_id, actor_id, seq, lamport, object_id, op_type, patch, created_at)
         VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
         ON CONFLICT(op_id) DO NOTHING",
        params![
            op.op_id,
            op.board_id,
            op.actor_id,
            op.seq,
            op.lamport,
            op.object_id,
            op.op_type,
            op.patch,
            op.created_at,
        ],
    )?;
    Ok(())
}

pub fn get_board_ops_since(
    pool: &DbPool,
    board_id: i64,
    since_lamport: i64,
    limit: i64,
) -> Result<Vec<crate::models::BoardOp>> {
    let conn = pool.get()?;
    let mut stmt = conn.prepare(
        "SELECT op_id, board_id, actor_id, seq, lamport, object_id, op_type, patch, created_at
         FROM board_ops
         WHERE board_id = ?1 AND lamport > ?2
         ORDER BY lamport ASC
         LIMIT ?3",
    )?;
    let rows = stmt
        .query_map(params![board_id, since_lamport, limit], |row| {
            Ok(crate::models::BoardOp {
                op_id: row.get(0)?,
                board_id: row.get(1)?,
                actor_id: row.get(2)?,
                seq: row.get(3)?,
                lamport: row.get(4)?,
                object_id: row.get(5)?,
                op_type: row.get(6)?,
                patch: row.get(7)?,
                created_at: row.get(8)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

pub fn get_items_by_ids(pool: &DbPool, ids: &[i64]) -> Result<Vec<Item>> {
    if ids.is_empty() {
        return Ok(vec![]);
    }
    let conn = pool.get()?;
    let placeholders = std::iter::repeat("?").take(ids.len()).collect::<Vec<_>>().join(",");
    let sql = format!(
        "SELECT * FROM items WHERE id IN ({}) AND deleted_at IS NULL ORDER BY id",
        placeholders
    );
    let mut stmt = conn.prepare(&sql)?;
    let binds: Vec<Value> = ids.iter().map(|i| Value::Integer(*i)).collect();
    let mut items: Vec<Item> = stmt
        .query_map(params_from_iter(binds.iter()), row_to_item)?
        .collect::<Result<Vec<_>, _>>()?;
    // Hydrate tags / collections / embeddings the same way query_items does.
    for it in items.iter_mut() {
        let mut t = conn.prepare(
            "SELECT t.name, t.source FROM tags t JOIN item_tags it ON it.tag_id = t.id WHERE it.item_id = ?1",
        )?;
        let pairs: Vec<(String, String)> = t
            .query_map(params![it.id], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
            })?
            .collect::<Result<Vec<_>, _>>()?;
        // Manual tags only — AI tags are surfaced separately via ai_tags so
        // the detail panel can render them in their own section without
        // duplicating in the manual list.
        it.tags = pairs
            .iter()
            .filter(|(_, s)| s != "ai")
            .map(|(n, _)| n.clone())
            .collect();
        it.ai_tags = pairs
            .iter()
            .filter(|(_, s)| s == "ai")
            .map(|(n, _)| n.clone())
            .collect();
        let mut c = conn.prepare(
            "SELECT collection_id FROM item_collections WHERE item_id = ?1",
        )?;
        it.collections = c
            .query_map(params![it.id], |r| r.get::<_, i64>(0))?
            .collect::<Result<Vec<_>, _>>()?;
        let mut e = conn
            .prepare("SELECT model FROM item_embeddings WHERE item_id = ?1")?;
        it.embeddings = e
            .query_map(params![it.id], |r| r.get::<_, String>(0))?
            .collect::<Result<Vec<_>, _>>()?;
    }
    Ok(items)
}

// ---- tags ----

pub fn list_tags(pool: &DbPool) -> Result<Vec<Tag>> {
    let conn = pool.get()?;
    let mut stmt = conn.prepare(
        "SELECT t.id, t.name, t.color, t.source,
                (SELECT COUNT(*) FROM item_tags it WHERE it.tag_id = t.id) AS item_count
         FROM tags t ORDER BY item_count DESC, t.name",
    )?;
    let rows = stmt
        .query_map([], |row| {
            Ok(Tag {
                id: row.get(0)?,
                name: row.get(1)?,
                color: row.get(2)?,
                source: row.get(3)?,
                item_count: row.get(4)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

pub fn ensure_tag(pool: &DbPool, name: &str, source: &str) -> Result<i64> {
    let conn = pool.get()?;
    conn.execute(
        "INSERT INTO tags(name, source) VALUES(?1, ?2)
         ON CONFLICT(name) DO NOTHING",
        params![name, source],
    )?;
    let id: i64 = conn.query_row(
        "SELECT id FROM tags WHERE name = ?1",
        params![name],
        |r| r.get(0),
    )?;
    Ok(id)
}


pub fn add_tag_to_item(pool: &DbPool, item_id: i64, tag_id: i64) -> Result<()> {
    let conn = pool.get()?;
    conn.execute(
        "INSERT OR IGNORE INTO item_tags(item_id, tag_id) VALUES(?1, ?2)",
        params![item_id, tag_id],
    )?;
    Ok(())
}

pub fn remove_tag_from_item(pool: &DbPool, item_id: i64, tag_id: i64) -> Result<()> {
    let conn = pool.get()?;
    conn.execute(
        "DELETE FROM item_tags WHERE item_id = ?1 AND tag_id = ?2",
        params![item_id, tag_id],
    )?;
    Ok(())
}

pub fn delete_tag(pool: &DbPool, id: i64) -> Result<()> {
    let conn = pool.get()?;
    conn.execute("DELETE FROM tags WHERE id = ?1", params![id])?;
    Ok(())
}

// ---- source facets ----

pub fn list_source_sites(
    pool: &DbPool,
    library_id: Option<i64>,
) -> Result<Vec<crate::models::SourceFacet>> {
    let conn = pool.get()?;
    let mut sql = String::from(
        "SELECT i.source_site, COUNT(*) AS c FROM items i \
         WHERE i.deleted_at IS NULL AND i.source_site IS NOT NULL AND i.source_site != ''",
    );
    let mut binds: Vec<Value> = Vec::new();
    if let Some(lid) = library_id {
        sql.push_str(" AND i.library_id = ?");
        binds.push(Value::Integer(lid));
    }
    sql.push_str(" GROUP BY i.source_site ORDER BY c DESC, i.source_site");
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt
        .query_map(params_from_iter(binds.iter()), |row| {
            Ok(crate::models::SourceFacet {
                name: row.get(0)?,
                item_count: row.get(1)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

pub fn list_authors(
    pool: &DbPool,
    library_id: Option<i64>,
) -> Result<Vec<crate::models::SourceFacet>> {
    let conn = pool.get()?;
    let mut sql = String::from(
        "SELECT i.source_author, COUNT(*) AS c FROM items i \
         WHERE i.deleted_at IS NULL AND i.source_author IS NOT NULL AND i.source_author != ''",
    );
    let mut binds: Vec<Value> = Vec::new();
    if let Some(lid) = library_id {
        sql.push_str(" AND i.library_id = ?");
        binds.push(Value::Integer(lid));
    }
    sql.push_str(" GROUP BY i.source_author ORDER BY c DESC, i.source_author");
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt
        .query_map(params_from_iter(binds.iter()), |row| {
            Ok(crate::models::SourceFacet {
                name: row.get(0)?,
                item_count: row.get(1)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

// ---- items ----

#[allow(clippy::too_many_arguments)]
pub fn insert_item(
    pool: &DbPool,
    library_id: Option<i64>,
    hash: &str,
    file_path: &str,
    thumb_path: Option<&str>,
    mime: &str,
    kind: &str,
    width: Option<i64>,
    height: Option<i64>,
    size_bytes: i64,
    source_url: Option<&str>,
    source_site: Option<&str>,
    source_title: Option<&str>,
    source_author: Option<&str>,
) -> Result<i64> {
    let conn = pool.get()?;
    let now = chrono::Utc::now().to_rfc3339();
    conn.execute(
        "INSERT INTO items(library_id, hash, file_path, thumb_path, mime, kind, width, height, size_bytes,
            source_url, source_site, source_title, source_author, added_at)
         VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14)",
        params![
            library_id, hash, file_path, thumb_path, mime, kind, width, height, size_bytes,
            source_url, source_site, source_title, source_author, now
        ],
    )?;
    Ok(conn.last_insert_rowid())
}

pub fn save_embedding(pool: &DbPool, item_id: i64, model: &str, data: &[u8]) -> Result<()> {
    let conn = pool.get()?;
    conn.execute(
        "INSERT INTO item_embeddings(item_id, model, data) VALUES(?1, ?2, ?3)
         ON CONFLICT(item_id) DO UPDATE SET model = excluded.model, data = excluded.data",
        params![item_id, model, data],
    )?;
    Ok(())
}

pub fn list_all_embeddings(pool: &DbPool, model: &str) -> Result<Vec<(i64, Vec<u8>)>> {
    let conn = pool.get()?;
    let mut stmt = conn.prepare(
        "SELECT item_id, data FROM item_embeddings WHERE model = ?1",
    )?;
    let rows = stmt
        .query_map(params![model], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, Vec<u8>>(1)?)))?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

pub fn list_items_without_ai_tags(pool: &DbPool, library_id: Option<i64>, limit: i64) -> Result<Vec<i64>> {
    let conn = pool.get()?;
    let mut sql = String::from(
        "SELECT i.id FROM items i \
         WHERE i.kind IN ('image', 'gif') \
         AND NOT EXISTS ( \
             SELECT 1 FROM item_tags it \
             JOIN tags t ON t.id = it.tag_id \
             WHERE it.item_id = i.id AND t.source = 'ai' \
         )",
    );
    if library_id.is_some() {
        sql.push_str(" AND i.library_id = ?");
    }
    sql.push_str(" ORDER BY i.added_at DESC LIMIT ?");
    let mut stmt = conn.prepare(&sql)?;
    let rows: Vec<i64> = if let Some(lid) = library_id {
        stmt.query_map(params![lid, limit], |r| r.get::<_, i64>(0))?
            .collect::<Result<Vec<_>, _>>()?
    } else {
        stmt.query_map(params![limit], |r| r.get::<_, i64>(0))?
            .collect::<Result<Vec<_>, _>>()?
    };
    Ok(rows)
}

/// Look up an item by content hash. Returns the id and whether the row is
/// currently in the trash (deleted_at IS NOT NULL). Import dedupe uses this
/// to auto-restore previously-trashed items rather than silently dropping
/// the re-import as a duplicate.
pub fn find_item_by_hash_with_trash(
    pool: &DbPool,
    hash: &str,
) -> Result<Option<(i64, bool)>> {
    let conn = pool.get()?;
    let row: Option<(i64, Option<String>)> = conn
        .query_row(
            "SELECT id, deleted_at FROM items WHERE hash = ?1",
            params![hash],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .ok();
    Ok(row.map(|(id, deleted)| (id, deleted.is_some())))
}

fn row_to_item(row: &Row) -> rusqlite::Result<Item> {
    Ok(Item {
        id: row.get("id")?,
        hash: row.get("hash")?,
        library_id: row.get("library_id").ok(),
        file_path: row.get("file_path")?,
        ai_tags: vec![],
        embeddings: vec![],
        thumb_path: row.get("thumb_path")?,
        mime: row.get("mime")?,
        kind: row.get("kind")?,
        width: row.get("width")?,
        height: row.get("height")?,
        size_bytes: row.get("size_bytes")?,
        source_url: row.get("source_url")?,
        source_site: row.get("source_site")?,
        source_title: row.get("source_title")?,
        source_author: row.get("source_author")?,
        posted_at: row.get("posted_at")?,
        added_at: row.get("added_at")?,
        deleted_at: row.get("deleted_at").ok(),
        folder_id: row.get("folder_id")?,
        is_favorite: row.get::<_, i64>("is_favorite")? != 0,
        notes: row.get("notes")?,
        tags: vec![],
        collections: vec![],
    })
}

pub fn set_item_title(
    pool: &DbPool,
    item_id: i64,
    title: Option<&str>,
) -> Result<()> {
    let conn = pool.get()?;
    conn.execute(
        "UPDATE items SET source_title = ?1 WHERE id = ?2",
        params![title, item_id],
    )?;
    Ok(())
}


pub fn query_items(pool: &DbPool, q: &ItemQuery) -> Result<Vec<Item>> {
    let conn = pool.get()?;
    let mut sql = String::from(
        "SELECT DISTINCT i.* FROM items i \
         LEFT JOIN item_tags it ON it.item_id = i.id \
         LEFT JOIN item_collections ic ON ic.item_id = i.id \
         WHERE 1=1",
    );
    let mut binds: Vec<Value> = Vec::new();

    // Trash filter: in_trash → only deleted; otherwise hide deleted.
    if q.in_trash.unwrap_or(false) {
        sql.push_str(" AND i.deleted_at IS NOT NULL");
    } else {
        sql.push_str(" AND i.deleted_at IS NULL");
    }

    if let Some(s) = q.search.as_deref().filter(|s| !s.is_empty()) {
        sql.push_str(" AND (i.source_title LIKE ?  OR i.source_author LIKE ? OR i.source_url LIKE ? OR i.notes LIKE ? OR i.id IN (SELECT item_id FROM item_tags WHERE tag_id IN (SELECT id FROM tags WHERE name LIKE ?)))");
        let pat = format!("%{}%", s);
        binds.push(Value::Text(pat.clone()));
        binds.push(Value::Text(pat.clone()));
        binds.push(Value::Text(pat.clone()));
        binds.push(Value::Text(pat.clone()));
        binds.push(Value::Text(pat));
    }
    if let Some(fid) = q.folder_id {
        sql.push_str(" AND i.folder_id = ?");
        binds.push(Value::Integer(fid));
    }
    if let Some(cid) = q.collection_id {
        sql.push_str(" AND ic.collection_id = ?");
        binds.push(Value::Integer(cid));
    }
    if let Some(tid) = q.tag_id {
        sql.push_str(" AND it.tag_id = ?");
        binds.push(Value::Integer(tid));
    }
    if let Some(lid) = q.library_id {
        sql.push_str(" AND i.library_id = ?");
        binds.push(Value::Integer(lid));
    }
    if let Some(fav) = q.is_favorite {
        sql.push_str(" AND i.is_favorite = ?");
        binds.push(Value::Integer(if fav { 1 } else { 0 }));
    }
    if let Some(k) = q.kind.as_deref() {
        sql.push_str(" AND i.kind = ?");
        binds.push(Value::Text(k.into()));
    }
    if let Some(site) = q.source_site.as_deref() {
        sql.push_str(" AND i.source_site = ?");
        binds.push(Value::Text(site.into()));
    }
    if let Some(author) = q.source_author.as_deref() {
        sql.push_str(" AND i.source_author = ?");
        binds.push(Value::Text(author.into()));
    }
    if let Some(o) = q.orientation.as_deref() {
        match o {
            "horizontal" => sql.push_str(" AND i.width > i.height"),
            "vertical" => sql.push_str(" AND i.height > i.width"),
            "square" => sql.push_str(" AND i.width = i.height"),
            _ => {}
        }
    }

    match q.sort.as_deref().unwrap_or("added_desc") {
        "added_asc" => sql.push_str(" ORDER BY i.added_at ASC"),
        "name" => sql.push_str(" ORDER BY i.source_title ASC"),
        _ => sql.push_str(" ORDER BY i.added_at DESC"),
    }

    sql.push_str(" LIMIT ? OFFSET ?");
    binds.push(Value::Integer(q.limit.unwrap_or(500)));
    binds.push(Value::Integer(q.offset.unwrap_or(0)));

    let mut stmt = conn.prepare(&sql)?;
    let mut items: Vec<Item> = stmt
        .query_map(params_from_iter(binds.iter()), row_to_item)?
        .collect::<Result<Vec<_>, _>>()?;

    for it in items.iter_mut() {
        let mut t = conn.prepare(
            "SELECT t.name, t.source FROM tags t JOIN item_tags it ON it.tag_id = t.id WHERE it.item_id = ?1",
        )?;
        let pairs: Vec<(String, String)> = t
            .query_map(params![it.id], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
            })?
            .collect::<Result<Vec<_>, _>>()?;
        // Manual tags only — AI tags are surfaced separately via ai_tags so
        // the detail panel can render them in their own section without
        // duplicating in the manual list.
        it.tags = pairs
            .iter()
            .filter(|(_, s)| s != "ai")
            .map(|(n, _)| n.clone())
            .collect();
        it.ai_tags = pairs
            .iter()
            .filter(|(_, s)| s == "ai")
            .map(|(n, _)| n.clone())
            .collect();
        let mut c = conn.prepare(
            "SELECT collection_id FROM item_collections WHERE item_id = ?1",
        )?;
        it.collections = c
            .query_map(params![it.id], |r| r.get::<_, i64>(0))?
            .collect::<Result<Vec<_>, _>>()?;
        let mut e = conn
            .prepare("SELECT model FROM item_embeddings WHERE item_id = ?1")?;
        it.embeddings = e
            .query_map(params![it.id], |r| r.get::<_, String>(0))?
            .collect::<Result<Vec<_>, _>>()?;
    }
    Ok(items)
}

pub fn get_item(pool: &DbPool, id: i64) -> Result<Option<Item>> {
    let conn = pool.get()?;
    let mut stmt = conn.prepare("SELECT * FROM items WHERE id = ?1")?;
    let mut rows = stmt.query_map(params![id], row_to_item)?;
    match rows.next() {
        Some(r) => {
            let mut item = r?;
            let mut t = conn.prepare(
                "SELECT t.name, t.source FROM tags t JOIN item_tags it ON it.tag_id = t.id WHERE it.item_id = ?1",
            )?;
            let pairs: Vec<(String, String)> = t
                .query_map(params![item.id], |r| {
                    Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
                })?
                .collect::<Result<Vec<_>, _>>()?;
            item.tags = pairs
                .iter()
                .filter(|(_, s)| s != "ai")
                .map(|(n, _)| n.clone())
                .collect();
            item.ai_tags = pairs
                .iter()
                .filter(|(_, s)| s == "ai")
                .map(|(n, _)| n.clone())
                .collect();
            let mut c = conn.prepare(
                "SELECT collection_id FROM item_collections WHERE item_id = ?1",
            )?;
            item.collections = c
                .query_map(params![item.id], |r| r.get::<_, i64>(0))?
                .collect::<Result<Vec<_>, _>>()?;
            let mut e = conn
                .prepare("SELECT model FROM item_embeddings WHERE item_id = ?1")?;
            item.embeddings = e
                .query_map(params![item.id], |r| r.get::<_, String>(0))?
                .collect::<Result<Vec<_>, _>>()?;
            Ok(Some(item))
        }
        None => Ok(None),
    }
}

pub fn set_item_folder(pool: &DbPool, item_id: i64, folder_id: Option<i64>) -> Result<()> {
    let conn = pool.get()?;
    conn.execute(
        "UPDATE items SET folder_id = ?1 WHERE id = ?2",
        params![folder_id, item_id],
    )?;
    Ok(())
}

pub fn set_item_favorite(pool: &DbPool, item_id: i64, fav: bool) -> Result<()> {
    let conn = pool.get()?;
    conn.execute(
        "UPDATE items SET is_favorite = ?1 WHERE id = ?2",
        params![if fav { 1 } else { 0 }, item_id],
    )?;
    Ok(())
}

pub fn set_item_notes(pool: &DbPool, item_id: i64, notes: Option<&str>) -> Result<()> {
    let conn = pool.get()?;
    conn.execute(
        "UPDATE items SET notes = ?1 WHERE id = ?2",
        params![notes, item_id],
    )?;
    Ok(())
}

/// Soft delete: move to Trash. Item stays in DB; views hide it. Files on
/// disk are NOT removed until `permanently_delete_item` runs.
pub fn soft_delete_item(pool: &DbPool, id: i64) -> Result<()> {
    let conn = pool.get()?;
    let now = chrono::Utc::now().to_rfc3339();
    conn.execute(
        "UPDATE items SET deleted_at = ?1 WHERE id = ?2",
        params![now, id],
    )?;
    Ok(())
}

/// Restore a trashed item.
pub fn restore_item(pool: &DbPool, id: i64) -> Result<()> {
    let conn = pool.get()?;
    conn.execute(
        "UPDATE items SET deleted_at = NULL WHERE id = ?1",
        params![id],
    )?;
    Ok(())
}

/// Permanent removal — drops the row (cascades to item_tags / item_collections /
/// board_items / item_embeddings via FK ON DELETE CASCADE). Caller is
/// responsible for removing the file/thumbnail on disk.
pub fn delete_item(pool: &DbPool, id: i64) -> Result<()> {
    let conn = pool.get()?;
    conn.execute("DELETE FROM items WHERE id = ?1", params![id])?;
    Ok(())
}

/// IDs of all currently-trashed items (optionally scoped to one library) for
/// "Empty Trash" workflows.
pub fn list_trashed_item_ids(pool: &DbPool, library_id: Option<i64>) -> Result<Vec<i64>> {
    let conn = pool.get()?;
    let mut sql = String::from("SELECT id FROM items WHERE deleted_at IS NOT NULL");
    if library_id.is_some() {
        sql.push_str(" AND library_id = ?");
    }
    let mut stmt = conn.prepare(&sql)?;
    let rows: Vec<i64> = if let Some(lid) = library_id {
        stmt.query_map(params![lid], |r| r.get::<_, i64>(0))?
            .collect::<Result<Vec<_>, _>>()?
    } else {
        stmt.query_map([], |r| r.get::<_, i64>(0))?
            .collect::<Result<Vec<_>, _>>()?
    };
    Ok(rows)
}

pub fn update_item_thumb(
    pool: &DbPool,
    id: i64,
    thumb_path: Option<&str>,
    width: Option<i64>,
    height: Option<i64>,
) -> Result<()> {
    let conn = pool.get()?;
    conn.execute(
        "UPDATE items SET thumb_path = ?1, width = COALESCE(?2, width), height = COALESCE(?3, height) WHERE id = ?4",
        params![thumb_path, width, height, id],
    )?;
    Ok(())
}

/// (hash, thumb_path) of every live item in a library that has a thumbnail.
pub fn thumb_rows_for_library(pool: &DbPool, library_id: i64) -> Result<Vec<(String, String)>> {
    let conn = pool.get()?;
    let mut stmt = conn.prepare(
        "SELECT hash, thumb_path FROM items
         WHERE library_id = ?1 AND thumb_path IS NOT NULL AND deleted_at IS NULL
         ORDER BY added_at DESC",
    )?;
    let rows = stmt
        .query_map(params![library_id], |r| Ok((r.get(0)?, r.get(1)?)))?
        .collect::<rusqlite::Result<Vec<(String, String)>>>()?;
    Ok(rows)
}

// ---- pHash ----

pub fn set_item_phash(pool: &DbPool, id: i64, phash: i64) -> Result<()> {
    let conn = pool.get()?;
    conn.execute(
        "UPDATE items SET phash = ?1 WHERE id = ?2",
        params![phash, id],
    )?;
    Ok(())
}

pub fn list_items_missing_phash(
    pool: &DbPool,
    library_id: Option<i64>,
    limit: i64,
) -> Result<Vec<i64>> {
    let conn = pool.get()?;
    let mut sql = String::from(
        "SELECT id FROM items WHERE phash IS NULL AND kind IN ('image', 'gif') AND deleted_at IS NULL",
    );
    if library_id.is_some() {
        sql.push_str(" AND library_id = ?");
    }
    sql.push_str(" ORDER BY added_at DESC LIMIT ?");
    let mut stmt = conn.prepare(&sql)?;
    let rows: Vec<i64> = if let Some(lid) = library_id {
        stmt.query_map(params![lid, limit], |r| r.get::<_, i64>(0))?
            .collect::<Result<Vec<_>, _>>()?
    } else {
        stmt.query_map(params![limit], |r| r.get::<_, i64>(0))?
            .collect::<Result<Vec<_>, _>>()?
    };
    Ok(rows)
}

/// Read every (id, phash) pair so the caller can do an in-memory near-dup
/// scan with Hamming distance. We intentionally avoid pushing the O(n²)
/// comparison into SQL since 64-bit XOR + popcount is trivial in Rust.
pub fn list_all_phashes(pool: &DbPool, library_id: Option<i64>) -> Result<Vec<(i64, i64)>> {
    let conn = pool.get()?;
    let mut sql = String::from(
        "SELECT id, phash FROM items WHERE phash IS NOT NULL AND kind IN ('image', 'gif') AND deleted_at IS NULL",
    );
    if library_id.is_some() {
        sql.push_str(" AND library_id = ?");
    }
    let mut stmt = conn.prepare(&sql)?;
    let rows: Vec<(i64, i64)> = if let Some(lid) = library_id {
        stmt.query_map(params![lid], |r| {
            Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?))
        })?
        .collect::<Result<Vec<_>, _>>()?
    } else {
        stmt.query_map([], |r| {
            Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?))
        })?
        .collect::<Result<Vec<_>, _>>()?
    };
    Ok(rows)
}

