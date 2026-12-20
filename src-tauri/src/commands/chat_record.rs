//! Auxin's own record of Codex and agy chats, so a past chat can show its
//! transcript (Claude's is read from its own files instead). One JSONL file
//! per session at `<app data>/chat-records/<session id>.jsonl`; the lines are
//! written and read by `src/agents/chatRecord.ts`.

use std::io::Write;
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

/// Session ids are `agent-<uuid>`: only ASCII letters, digits and `-`, so the path can't leave the folder.
fn is_session_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 64 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
}

fn record_path(app: &AppHandle, id: &str) -> Result<PathBuf, String> {
    if !is_session_id(id) {
        return Err("invalid session id".into());
    }
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?.join("chat-records");
    Ok(dir.join(format!("{id}.jsonl")))
}

/// Appends one line (a newline is added) to the session's record, creating it if needed.
#[tauri::command]
pub fn chat_record_append(app: AppHandle, id: String, line: String) -> Result<(), String> {
    let path = record_path(&app, &id)?;
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let mut file = std::fs::OpenOptions::new().create(true).append(true).open(&path).map_err(|e| e.to_string())?;
    writeln!(file, "{}", line.replace('\n', " ")).map_err(|e| e.to_string())
}

/// The session's record, or `None` when nothing was recorded.
#[tauri::command(async)]
pub fn chat_record_read(app: AppHandle, id: String) -> Result<Option<String>, String> {
    let path = record_path(&app, &id)?;
    match std::fs::read_to_string(&path) {
        Ok(text) => Ok(Some(text)),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error.to_string()),
    }
}

/// Deletes these sessions' records; a missing one is fine.
#[tauri::command]
pub fn chat_record_delete(app: AppHandle, ids: Vec<String>) -> Result<(), String> {
    for id in ids {
        let path = record_path(&app, &id)?;
        match std::fs::remove_file(&path) {
            Ok(()) => {}
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => return Err(format!("{}: {error}", path.display())),
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::is_session_id;

    #[test]
    fn session_ids_cannot_escape_the_folder() {
        assert!(is_session_id("agent-0f8a1c2e-1234-4abc-9def-0123456789ab"));
        assert!(!is_session_id("../secrets"));
        assert!(!is_session_id("a/b"));
        assert!(!is_session_id(""));
    }
}
