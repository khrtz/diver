use serde::Serialize;
use tauri::{AppHandle, Emitter};

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct LogEvent<'a> {
    pub session_id: &'a str,
    pub level: &'a str,
    pub message: String,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ProgressEvent<'a> {
    pub session_id: &'a str,
    pub current: usize,
    pub total: Option<usize>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct SessionEvent<'a> {
    pub session_id: &'a str,
    pub status: &'a str, // "start" | "done" | "error"
    pub added: usize,
    pub deduped: usize,
    pub failed: usize,
    pub message: Option<String>,
}

pub struct Reporter {
    pub app: AppHandle,
    pub session_id: String,
    pub label: String,
}

impl Reporter {
    pub fn new(app: AppHandle, session_id: impl Into<String>, label: impl Into<String>) -> Self {
        Self {
            app,
            session_id: session_id.into(),
            label: label.into(),
        }
    }

    pub fn start(&self, total: Option<usize>) {
        let _ = self.app.emit(
            "import:session",
            SessionEvent {
                session_id: &self.session_id,
                status: "start",
                added: 0,
                deduped: 0,
                failed: 0,
                message: Some(self.label.clone()),
            },
        );
        if let Some(t) = total {
            self.progress(0, Some(t));
        }
    }

    pub fn info(&self, msg: impl Into<String>) {
        let _ = self.app.emit(
            "import:log",
            LogEvent {
                session_id: &self.session_id,
                level: "info",
                message: msg.into(),
            },
        );
    }

    pub fn warn(&self, msg: impl Into<String>) {
        let _ = self.app.emit(
            "import:log",
            LogEvent {
                session_id: &self.session_id,
                level: "warn",
                message: msg.into(),
            },
        );
    }

    pub fn error(&self, msg: impl Into<String>) {
        let _ = self.app.emit(
            "import:log",
            LogEvent {
                session_id: &self.session_id,
                level: "error",
                message: msg.into(),
            },
        );
    }

    pub fn progress(&self, current: usize, total: Option<usize>) {
        let _ = self.app.emit(
            "import:progress",
            ProgressEvent {
                session_id: &self.session_id,
                current,
                total,
            },
        );
    }

    pub fn done(&self, added: usize, deduped: usize, failed: usize) {
        let _ = self.app.emit(
            "import:session",
            SessionEvent {
                session_id: &self.session_id,
                status: "done",
                added,
                deduped,
                failed,
                message: None,
            },
        );
    }

    pub fn fail(&self, msg: impl Into<String>) {
        let _ = self.app.emit(
            "import:session",
            SessionEvent {
                session_id: &self.session_id,
                status: "error",
                added: 0,
                deduped: 0,
                failed: 0,
                message: Some(msg.into()),
            },
        );
    }
}
