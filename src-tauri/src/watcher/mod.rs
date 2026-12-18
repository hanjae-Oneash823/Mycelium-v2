use crate::vault_files::is_vault_file;
use notify::RecursiveMode;
use notify_debouncer_full::{new_debouncer, DebounceEventResult, Debouncer, RecommendedCache};
use serde::Serialize;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};

const DEBOUNCE_MS: u64 = 250;

/// Holds the live debouncer so it isn't dropped (which stops watching) after
/// `watch_vault` returns, and so a later vault switch can replace it.
#[derive(Default)]
pub struct WatcherState(pub Mutex<Option<Debouncer<notify::RecommendedWatcher, RecommendedCache>>>);

#[derive(Clone, Serialize)]
pub struct VaultChangeEvent {
    pub path: String,
    pub kind: String, // "created" | "modified" | "removed"
    /// The old path, when the event is the new end of a rename notify paired up.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub from: Option<String>,
}

fn change(path: &std::path::Path, kind: &str, from: Option<String>) -> VaultChangeEvent {
    VaultChangeEvent { path: path.to_string_lossy().to_string(), kind: kind.to_string(), from }
}

/// A rename (an agent's `mv`, Finder) arrives as Modify(Name). Reported as a remove of the
/// old path and a create of the new one, so the note row and open tabs follow it; macOS
/// gives one unpaired event per path, which `externalRenames.ts` pairs up.
fn rename_changes(mode: notify::event::RenameMode, paths: &[PathBuf]) -> Vec<VaultChangeEvent> {
    if let (notify::event::RenameMode::Both, [from, to]) = (mode, paths) {
        let mut out = Vec::new();
        if is_vault_file(from) {
            out.push(change(from, "removed", None));
        }
        if is_vault_file(to) {
            let old = is_vault_file(from).then(|| from.to_string_lossy().to_string());
            out.push(change(to, "created", old));
        }
        return out;
    }
    paths
        .iter()
        .filter(|path| is_vault_file(path))
        .map(|path| change(path, if path.exists() { "created" } else { "removed" }, None))
        .collect()
}

/// Starts (or restarts, if already watching) a debounced recursive watch over
/// `path`. Rust never parses the changed file — it only tells the frontend
/// which tracked path changed and how; parsing/indexing is TypeScript's job.
#[tauri::command]
pub fn watch_vault(app: AppHandle, path: String) -> Result<(), String> {
    let state = app.state::<WatcherState>();
    let mut guard = state.0.lock().map_err(|e| e.to_string())?;

    let app_for_events = app.clone();
    let mut debouncer = new_debouncer(
        Duration::from_millis(DEBOUNCE_MS),
        None,
        move |result: DebounceEventResult| {
            let events = match result {
                Ok(events) => events,
                // Transient watch errors aren't independently actionable here —
                // the frontend's startup/periodic reconciliation pass is the
                // correctness backstop if a change is ever missed.
                Err(_) => return,
            };

            // Collected into one batch and emitted as a single event, rather
            // than one `emit` per path, so the frontend can process every
            // `removed` event (tombstoning) to completion before any
            // `created`/`modified` event in the same debounce window —
            // resolveNoteId's rename detection (syncEngine.ts) needs the old
            // path already tombstoned before a same-batch rename target syncs.
            let mut batch: Vec<VaultChangeEvent> = Vec::new();

            for debounced in events {
                if let notify::EventKind::Modify(notify::event::ModifyKind::Name(mode)) = debounced.event.kind {
                    batch.extend(rename_changes(mode, &debounced.event.paths));
                    continue;
                }
                let kind = match debounced.event.kind {
                    notify::EventKind::Create(_) => "created",
                    notify::EventKind::Modify(_) => "modified",
                    notify::EventKind::Remove(_) => "removed",
                    _ => continue,
                };

                for changed_path in &debounced.event.paths {
                    if !is_vault_file(changed_path) {
                        continue;
                    }
                    batch.push(change(changed_path, kind, None));
                }
            }

            if !batch.is_empty() {
                let _ = app_for_events.emit("vault://changed", batch);
            }
        },
    )
    .map_err(|e| e.to_string())?;

    debouncer
        .watch(PathBuf::from(&path), RecursiveMode::Recursive)
        .map_err(|e| e.to_string())?;

    *guard = Some(debouncer);
    Ok(())
}
