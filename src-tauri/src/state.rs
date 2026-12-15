use anyhow::{anyhow, Result};
use parking_lot::RwLock;
use std::path::PathBuf;
use std::sync::Arc;

use crate::db::{open_pool, DbPool};
use crate::models::Library;

pub struct AppState {
    pub config_dir: PathBuf,
    pub pool: DbPool,
    pub http: reqwest::Client,
    pub libraries: RwLock<Vec<Library>>,
    pub active_library_id: RwLock<Option<i64>>,
    pub ml: tokio::sync::Mutex<Option<crate::ml::TaggerSession>>,
    pub clip: tokio::sync::Mutex<Option<crate::clip::ClipSession>>,
    pub clip_probe_cache: tokio::sync::Mutex<Option<std::collections::HashMap<String, Vec<f32>>>>,
}

impl AppState {
    pub fn new(config_dir: PathBuf) -> Result<Arc<Self>> {
        std::fs::create_dir_all(&config_dir).ok();
        let db_path = config_dir.join("imagebox.db");
        let pool = open_pool(&db_path)?;

        let libraries = crate::db::list_libraries(&pool)?;
        let active = match crate::db::get_setting(&pool, "active_library_id")? {
            Some(s) => s.parse::<i64>().ok(),
            None => libraries.first().map(|l| l.id),
        };

        let http = reqwest::Client::builder()
            .user_agent(
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 \
                 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
            )
            .timeout(std::time::Duration::from_secs(60))
            .build()?;

        Ok(Arc::new(Self {
            config_dir,
            pool,
            http,
            libraries: RwLock::new(libraries),
            active_library_id: RwLock::new(active),
            ml: tokio::sync::Mutex::new(None),
            clip: tokio::sync::Mutex::new(None),
            clip_probe_cache: tokio::sync::Mutex::new(None),
        }))
    }

    pub fn refresh_libraries(&self) -> Result<()> {
        let libs = crate::db::list_libraries(&self.pool)?;
        *self.libraries.write() = libs;
        Ok(())
    }

    pub fn library_root(&self, id: i64) -> Result<PathBuf> {
        let libs = self.libraries.read();
        let lib = libs
            .iter()
            .find(|l| l.id == id)
            .ok_or_else(|| anyhow!("library {} not found", id))?;
        Ok(PathBuf::from(&lib.root_path))
    }

    pub fn active_library_id(&self) -> Result<i64> {
        self.active_library_id
            .read()
            .ok_or_else(|| anyhow!("active library not set"))
    }

    pub fn active_root(&self) -> Result<PathBuf> {
        let id = self.active_library_id()?;
        self.library_root(id)
    }

    pub fn set_active_library(&self, id: i64) -> Result<()> {
        let exists = self.libraries.read().iter().any(|l| l.id == id);
        if !exists {
            return Err(anyhow!("library {} not found", id));
        }
        crate::db::set_setting(&self.pool, "active_library_id", &id.to_string())?;
        *self.active_library_id.write() = Some(id);
        Ok(())
    }

    pub fn add_library(&self, name: &str, root_path: &PathBuf) -> Result<i64> {
        std::fs::create_dir_all(root_path)?;
        std::fs::create_dir_all(root_path.join("images"))?;
        std::fs::create_dir_all(root_path.join("thumbs"))?;
        let id = crate::db::create_library(&self.pool, name, &root_path.to_string_lossy())?;
        self.refresh_libraries()?;
        if self.active_library_id.read().is_none() {
            self.set_active_library(id)?;
        }
        Ok(id)
    }
}

// Re-export so RwLock generics don't need explicit imports at call sites.
pub use parking_lot as _parking_lot;
