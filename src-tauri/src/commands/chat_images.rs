//! Which of the vault's attachments appear in agent chats. A pasted image reaches the agent as an absolute
//! path in the message (`src/terminal/terminalImagePaste.ts`), so the chat histories are searched for those.

use std::collections::HashSet;
use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Mutex;
use unicode_normalization::UnicodeNormalization;

/// Histories run to gigabytes; a few readers are plenty for a disk.
const MAX_READERS: usize = 4;

/// Where Claude Code, Codex and this app keep chats. The CLIs' folders cover chats run in the terminal too.
pub fn history_dirs(app_data: &Path, home: &Path) -> Vec<PathBuf> {
    vec![
        app_data.join("chat-records"),
        home.join(".claude/projects"),
        home.join(".codex/sessions"),
        home.join(".codex/archived_sessions"),
    ]
}

/// The members of `names` (paths inside `<root>/attachments/`) that some chat in `dirs` mentions.
pub fn find_in_chats(root: &Path, names: &[&str], dirs: &[PathBuf]) -> Result<HashSet<String>, String> {
    if names.is_empty() {
        return Ok(HashSet::new());
    }
    let mut files = Vec::new();
    for dir in dirs {
        collect_histories(dir, &mut files)?;
    }
    let folders = spellings(&format!("{}/attachments/", root.display()));
    let names: Vec<(&str, Vec<String>)> = names.iter().map(|name| (*name, spellings(name))).collect();
    let next = AtomicUsize::new(0);
    let found = Mutex::new(HashSet::new());
    let error = Mutex::new(None);
    std::thread::scope(|scope| {
        for _ in 0..MAX_READERS.min(files.len()) {
            scope.spawn(|| {
                while let Some(path) = files.get(next.fetch_add(1, Ordering::Relaxed)) {
                    match fs::read(path) {
                        Ok(bytes) => {
                            let here = mentioned(&String::from_utf8_lossy(&bytes), &folders, &names);
                            found.lock().unwrap().extend(here);
                        }
                        Err(e) if e.kind() == ErrorKind::NotFound => {}
                        Err(e) => *error.lock().unwrap() = Some(unreadable(path, &e)),
                    }
                }
            });
        }
    });
    match error.into_inner().unwrap() {
        Some(error) => Err(error),
        None => Ok(found.into_inner().unwrap()),
    }
}

fn mentioned(text: &str, folders: &[String], names: &[(&str, Vec<String>)]) -> HashSet<String> {
    let mut found = HashSet::new();
    for folder in folders {
        for (at, _) in text.match_indices(folder.as_str()) {
            let rest = &text[at + folder.len()..];
            found.extend(names.iter().filter(|(_, forms)| forms.iter().any(|form| rest.starts_with(form.as_str()))).map(|(name, _)| (*name).to_owned()));
        }
    }
    found
}

/// `text` with accents composed and decomposed (macOS uses both), each as is and as JSON writes it.
fn spellings(text: &str) -> Vec<String> {
    let mut forms: Vec<String> = [text.to_owned(), text.nfc().collect(), text.nfd().collect()]
        .into_iter()
        .flat_map(|form| {
            let quoted = serde_json::Value::from(form.as_str()).to_string();
            [quoted[1..quoted.len() - 1].to_owned(), form]
        })
        .collect();
    forms.sort();
    forms.dedup();
    forms
}

fn collect_histories(dir: &Path, files: &mut Vec<PathBuf>) -> Result<(), String> {
    let entries = match fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok(()), // that agent was never used
        Err(error) => return Err(unreadable(dir, &error)),
    };
    for entry in entries {
        let entry = entry.map_err(|e| unreadable(dir, &e))?;
        let path = entry.path();
        if entry.file_type().map_err(|e| unreadable(&path, &e))?.is_dir() {
            collect_histories(&path, files)?;
        } else if path.extension().is_some_and(|extension| extension == "jsonl") {
            files.push(path);
        }
    }
    Ok(())
}

fn unreadable(path: &Path, error: &std::io::Error) -> String {
    format!("Stopped, because the chat history \"{}\" couldn't be read and may show an attachment: {error}", path.display())
}
