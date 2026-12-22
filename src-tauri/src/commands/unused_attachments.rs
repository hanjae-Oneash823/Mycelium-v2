//! Finds files in `attachments/` folders that nothing in the vault mentions, and moves them to the
//! system Trash. Every doubt is settled in favor of keeping a file: a mere mention of its name counts
//! as use, and a file that can't be read stops the scan, since it might hold the only link.

use super::chat_images::{find_in_chats, history_dirs};
use aho_corasick::AhoCorasick;
use percent_encoding::percent_decode_str;
use serde::Serialize;
use std::collections::HashSet;
use std::fs;
use std::io::{ErrorKind, Read};
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager};
use unicode_normalization::UnicodeNormalization;

/// A file this new may belong to a chat or log entry still being written, whose link isn't on disk yet.
const KEEP_NEWER_THAN: Duration = Duration::from_secs(60 * 60);
/// The app's own documents: never offered for deletion.
const DOCUMENT_EXTENSIONS: &[&str] = &["md", "axdoc", "axcanvas", "pdf"];
/// The bin (`src/vault/trash.ts`). Its notes can be restored, so their links count; its files are left alone.
const BIN_FOLDER: &str = "Trash";
/// Copies of note text that can outlive the note's own links.
const SEARCH_INDEX_PREFIX: &str = "index.sqlite";
const SNIFF_BYTES: u64 = 8192;

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct UnusedAttachment {
    /// Vault-relative.
    path: String,
    size: u64,
    /// Nothing in the vault links to it, but an agent chat shows it.
    in_chat: bool,
}

#[derive(Serialize, Debug, Default)]
pub struct TrashOutcome {
    /// The ones moved.
    trashed: Vec<String>,
    /// Listed before, but in use or gone by now.
    skipped: usize,
    errors: Vec<String>,
}

#[tauri::command(async)]
pub fn find_unused_attachments(app: AppHandle, root: String) -> Result<Vec<UnusedAttachment>, String> {
    find_unused(Path::new(&root), &chat_dirs(&app)?, SystemTime::now())
}

fn chat_dirs(app: &AppHandle) -> Result<Vec<PathBuf>, String> {
    let app_data = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let home = app.path().home_dir().map_err(|e| e.to_string())?;
    Ok(history_dirs(&app_data, &home))
}

/// Moves `paths` to the system Trash, leaving out any that a fresh scan no longer finds unused
/// (or, with `keep_chat_images`, finds in a chat). `on_progress` gets how many of `paths` are dealt with,
/// starting with 0 once that scan is done.
#[tauri::command(async)]
pub fn trash_unused_attachments(
    app: AppHandle,
    root: String,
    paths: Vec<String>,
    keep_chat_images: bool,
    on_progress: Channel<usize>,
) -> Result<TrashOutcome, String> {
    let root = Path::new(&root);
    let unused = find_unused(root, &chat_dirs(&app)?, SystemTime::now())?;
    // A lost progress message only affects the bar, so it mustn't stop the work.
    let report = |done| drop(on_progress.send(done));
    Ok(trash_unused(root, &paths, unused, keep_chat_images, move_to_system_trash, report))
}

fn trash_unused(
    root: &Path,
    paths: &[String],
    unused_now: Vec<UnusedAttachment>,
    keep_chat_images: bool,
    trash: impl Fn(&Path) -> Result<(), String>,
    report: impl Fn(usize),
) -> TrashOutcome {
    let removable: HashSet<String> =
        unused_now.into_iter().filter(|file| !(keep_chat_images && file.in_chat)).map(|file| file.path).collect();
    let mut outcome = TrashOutcome::default();
    for (done, path) in paths.iter().enumerate() {
        report(done);
        if !removable.contains(path) {
            outcome.skipped += 1;
            continue;
        }
        match trash(&root.join(path)) {
            Ok(()) => outcome.trashed.push(path.clone()),
            Err(error) => outcome.errors.push(format!("{path}: {error}")),
        }
    }
    report(paths.len());
    outcome
}

fn find_unused(root: &Path, chat_dirs: &[PathBuf], now: SystemTime) -> Result<Vec<UnusedAttachment>, String> {
    let mut candidates = Vec::new();
    collect_candidates(root, root, false, now, &mut candidates)?;
    if !candidates.is_empty() {
        let mut mentions = Mentions::new(&candidates)?;
        note_mentions(root, &mut HashSet::new(), &mut mentions)?;
        let mut is_mentioned = mentions.is_mentioned.into_iter();
        candidates.retain(|_| !is_mentioned.next().unwrap_or(true));
    }
    let mut unused: Vec<_> = candidates.into_iter().map(|candidate| candidate.file).collect();
    let pasted: Vec<&str> = unused.iter().filter_map(|file| file.path.strip_prefix("attachments/")).collect();
    let in_chats = find_in_chats(root, &pasted, chat_dirs)?;
    for file in &mut unused {
        file.in_chat = file.path.strip_prefix("attachments/").is_some_and(|name| in_chats.contains(name));
    }
    // Biggest first: the ones most worth deleting.
    unused.sort_by(|a, b| b.size.cmp(&a.size).then_with(|| a.path.cmp(&b.path)));
    Ok(unused)
}

struct Candidate {
    file: UnusedAttachment,
    /// Any of these in any text means the file is used.
    needles: Vec<String>,
}

/// Looks for every candidate at once, so a text is read through only once however many there are.
struct Mentions {
    searcher: AhoCorasick,
    /// Which candidate each of the searcher's patterns belongs to.
    owners: Vec<usize>,
    /// Per candidate.
    is_mentioned: Vec<bool>,
}

impl Mentions {
    fn new(candidates: &[Candidate]) -> Result<Self, String> {
        let (owners, needles): (Vec<usize>, Vec<&String>) =
            candidates.iter().enumerate().flat_map(|(at, candidate)| candidate.needles.iter().map(move |needle| (at, needle))).unzip();
        let searcher = AhoCorasick::new(needles).map_err(|e| e.to_string())?;
        Ok(Self { searcher, owners, is_mentioned: vec![false; candidates.len()] })
    }

    fn search(&mut self, text: &str) {
        for spelling in spellings(text) {
            // Overlapping, or a name inside another name would be missed.
            for found in self.searcher.find_overlapping_iter(&spelling) {
                self.is_mentioned[self.owners[found.pattern().as_usize()]] = true;
            }
        }
    }
}

fn unreadable(path: &Path, error: &std::io::Error) -> String {
    format!("Stopped, because \"{}\" couldn't be read and may link to an attachment: {error}", path.display())
}

fn extension_of(name: &str) -> String {
    Path::new(name).extension().unwrap_or_default().to_string_lossy().to_lowercase()
}

fn is_document(name: &str) -> bool {
    DOCUMENT_EXTENSIONS.contains(&extension_of(name).as_str())
}

/// Symlinks are never followed here: only files really inside the vault can be removed.
fn collect_candidates(
    root: &Path,
    dir: &Path,
    is_in_attachments: bool,
    now: SystemTime,
    found: &mut Vec<Candidate>,
) -> Result<(), String> {
    for entry in fs::read_dir(dir).map_err(|e| unreadable(dir, &e))? {
        let entry = entry.map_err(|e| unreadable(dir, &e))?;
        let path = entry.path();
        // A name that isn't valid text can't be matched against links, so it is never offered.
        let Some(name) = entry.file_name().to_str().map(str::to_owned) else { continue };
        if name.starts_with('.') || (dir == root && name == BIN_FOLDER) {
            continue;
        }
        let meta = match entry.metadata() {
            Ok(meta) => meta,
            Err(error) if error.kind() == ErrorKind::NotFound => continue,
            Err(error) => return Err(unreadable(&path, &error)),
        };
        if meta.is_dir() {
            collect_candidates(root, &path, is_in_attachments || name == "attachments", now, found)?;
            continue;
        }
        // An unknown or future date counts as new.
        let is_new = !meta.modified().is_ok_and(|at| now.duration_since(at).is_ok_and(|age| age >= KEEP_NEWER_THAN));
        if !is_in_attachments || !meta.is_file() || is_document(&name) || is_new {
            continue;
        }
        let Some(relative) = path.strip_prefix(root).ok().and_then(Path::to_str) else { continue };
        found.push(Candidate {
            file: UnusedAttachment { path: relative.to_owned(), size: meta.len(), in_chat: false },
            needles: needles_for(relative, &name),
        });
    }
    Ok(())
}

/// The file name, plus `attachments/<folder>` for files in a subfolder, so a link to the folder keeps what's in it.
fn needles_for(relative: &str, name: &str) -> Vec<String> {
    let parts: Vec<&str> = relative.split('/').collect();
    let subfolder = parts
        .iter()
        .position(|part| *part == "attachments")
        .filter(|at| at + 2 < parts.len())
        .map(|at| format!("attachments/{}", parts[at + 1]));
    let mut needles: Vec<String> = std::iter::once(name.to_owned()).chain(subfolder).flat_map(|text| spellings(&text)).collect();
    needles.sort();
    needles.dedup();
    needles
}

/// Reads the whole vault, symlinked folders included (the app shows notes in those too), and notes
/// every candidate that is mentioned.
fn note_mentions(dir: &Path, visited: &mut HashSet<PathBuf>, mentions: &mut Mentions) -> Result<(), String> {
    let real_dir = fs::canonicalize(dir).map_err(|e| unreadable(dir, &e))?;
    if !visited.insert(real_dir) {
        return Ok(());
    }
    for entry in fs::read_dir(dir).map_err(|e| unreadable(dir, &e))? {
        let entry = entry.map_err(|e| unreadable(dir, &e))?;
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().into_owned();
        if name == ".git" || name.starts_with(SEARCH_INDEX_PREFIX) {
            continue;
        }
        // iCloud leaves `.note.md.icloud` in place of a file it has offloaded.
        if name.strip_prefix('.').and_then(|n| n.strip_suffix(".icloud")).is_some_and(is_document) {
            return Err(format!("Stopped, because \"{}\" is in iCloud and not downloaded, and may link to an attachment.", path.display()));
        }
        let meta = match fs::metadata(&path) {
            Ok(meta) => meta,
            Err(error) if error.kind() == ErrorKind::NotFound => continue, // broken link, or a temp file just renamed
            Err(error) => return Err(unreadable(&path, &error)),
        };
        if meta.is_dir() {
            note_mentions(&path, visited, mentions)?;
        } else if meta.is_file() {
            match read_text(&path, &name) {
                Ok(Some(text)) => mentions.search(&text),
                Ok(None) => {}
                Err(error) if error.kind() == ErrorKind::NotFound => {}
                Err(error) => return Err(unreadable(&path, &error)),
            }
        }
    }
    Ok(())
}

/// The file's text, or `None` for images and other binaries. Notes and the app's databases are always read.
fn read_text(path: &Path, name: &str) -> std::io::Result<Option<String>> {
    let extension = extension_of(name);
    // A PDF often starts like text, but its content is compressed: slow to search, with nothing to find.
    if extension == "pdf" {
        return Ok(None);
    }
    let is_always_read = matches!(extension.as_str(), "md" | "axdoc" | "axcanvas") || extension.starts_with("sqlite");
    let mut file = fs::File::open(path)?;
    let mut bytes = Vec::new();
    file.by_ref().take(SNIFF_BYTES).read_to_end(&mut bytes)?;
    if !is_always_read && bytes.contains(&0) {
        return Ok(None);
    }
    file.read_to_end(&mut bytes)?;
    Ok(Some(String::from_utf8_lossy(&bytes).into_owned()))
}

/// `text` as written and with its escapes undone (`%20`, `\u00e9`, `\(`, `&amp;`), both folded so that case,
/// accent encoding and the odd spaces in macOS screenshot names can't hide a match.
fn spellings(text: &str) -> [String; 2] {
    let unescaped = decode_unicode_escapes(text).replace('\\', "").replace("&amp;", "&").replace("&#39;", "'").replace("&quot;", "\"");
    [fold(text), fold(&percent_decode_str(&unescaped).decode_utf8_lossy())]
}

fn fold(text: &str) -> String {
    let mut folded = String::with_capacity(text.len());
    // Line by line, because most lines are plain ASCII and need no Unicode work.
    for line in text.split_inclusive('\n') {
        if line.is_ascii() {
            folded.push_str(&line.to_ascii_lowercase());
        } else {
            folded.extend(line.nfc().map(|c| if c.is_whitespace() { ' ' } else { c }).flat_map(char::to_lowercase));
        }
    }
    folded
}

/// Undoes JSON's `\uXXXX`, surrogate pairs included.
fn decode_unicode_escapes(text: &str) -> String {
    let mut parts = text.split("\\u");
    let mut result = parts.next().unwrap_or_default().to_owned();
    let mut units: Vec<u16> = Vec::new();
    let flush = |units: &mut Vec<u16>, result: &mut String| result.push_str(&String::from_utf16_lossy(&std::mem::take(units)));
    for part in parts {
        match part.get(..4).and_then(|hex| u16::from_str_radix(hex, 16).ok()) {
            Some(unit) => {
                units.push(unit);
                if part.len() > 4 {
                    flush(&mut units, &mut result);
                    result.push_str(&part[4..]);
                }
            }
            None => {
                flush(&mut units, &mut result);
                result.push_str("\\u");
                result.push_str(part);
            }
        }
    }
    flush(&mut units, &mut result);
    result
}

#[cfg(target_os = "macos")]
fn move_to_system_trash(path: &Path) -> Result<(), String> {
    trash_item(path).map(|_| ())
}

/// Returns where the file ended up, if macOS says.
#[cfg(target_os = "macos")]
fn trash_item(path: &Path) -> Result<Option<PathBuf>, String> {
    use objc2_foundation::{NSFileManager, NSString, NSURL};
    let path = path.to_str().ok_or("the path isn't valid text")?;
    let url = NSURL::fileURLWithPath(&NSString::from_str(path));
    let mut trashed = None;
    NSFileManager::defaultManager()
        .trashItemAtURL_resultingItemURL_error(&url, Some(&mut trashed))
        .map_err(|error| error.localizedDescription().to_string())?;
    Ok(trashed.and_then(|url| url.path()).map(|path| PathBuf::from(path.to_string())))
}

#[cfg(not(target_os = "macos"))]
fn move_to_system_trash(_path: &Path) -> Result<(), String> {
    Err("moving to the Trash is only supported on macOS".into())
}

#[cfg(test)]
#[path = "unused_attachments_tests.rs"]
mod tests;
