//! Backups of the data that exists only in SQLite: planner, health, usage history, and the sticky notes
//! and workspaces kept inside `index.sqlite` (the rest of that file is derived from the vault). They live in the app's
//! data folder, so losing or replacing the vault folder doesn't take them along.
//!
//! One backup is one folder, `<milliseconds>-<kind>`, with a file per store and a `manifest.json`.

use serde::{Deserialize, Serialize};
use sqlx::sqlite::{SqliteConnectOptions, SqliteConnection};
use sqlx::{Connection, Row};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager};

const BUSY_TIMEOUT: Duration = Duration::from_secs(3);
/// Under a day, so opening the app a little earlier than yesterday still counts as the next day.
const DUE_AFTER: Duration = Duration::from_secs(20 * 60 * 60);
const MANIFEST: &str = "manifest.json";
/// A backup being written; never listed.
const PARTIAL_PREFIX: &str = ".partial-";
const STICKY: &str = "sticky";
/// What `index.sqlite` holds that isn't derived; `meta` has the workspaces and collapsed folders.
const INDEX_TABLES: [&str; 3] = ["sticky_notes", "sticky_note_items", "meta"];

/// Databases copied whole, with the query that counts what's in them.
const WHOLE_FILES: [(&str, &str); 3] = [
    ("planner", "SELECT count(*) FROM nodes"),
    ("health", "SELECT (SELECT count(*) FROM habit_logs) + (SELECT count(*) FROM sleep_entries)"),
    ("usage", "SELECT count(*) FROM events"),
];
const STICKY_COUNT: &str = "SELECT count(*) FROM sticky_notes";

/// Backups and restores never overlap.
static RUNNING: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq)]
#[serde(rename_all = "kebab-case")]
pub enum Kind {
    Daily,
    Manual,
    BeforeRestore,
}

impl Kind {
    const ALL: [Kind; 3] = [Kind::Daily, Kind::Manual, Kind::BeforeRestore];

    fn name(self) -> &'static str {
        match self {
            Kind::Daily => "daily",
            Kind::Manual => "manual",
            Kind::BeforeRestore => "before-restore",
        }
    }

    /// How many to keep; the ones you made yourself are never removed.
    fn keep(self) -> Option<usize> {
        match self {
            Kind::Daily => Some(7),
            Kind::Manual => None,
            Kind::BeforeRestore => Some(3),
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Store {
    id: String,
    /// Tasks, log entries, notes…
    count: i64,
    /// Bytes on disk; for the live sticky notes, unknown (they share the index's file).
    size: Option<u64>,
}

#[derive(Serialize, Debug)]
pub struct Backup {
    id: String,
    created_ms: u64,
    kind: Kind,
    stores: Vec<Store>,
}

#[derive(Serialize)]
pub struct DataOverview {
    stores: Vec<Store>,
    index_size: u64,
    /// Newest first.
    backups: Vec<Backup>,
    folder: String,
}

#[tauri::command]
pub async fn data_overview(app: AppHandle, root: String) -> Result<DataOverview, String> {
    let folder = backup_folder(&app, &root)?;
    Ok(DataOverview {
        stores: live_stores(Path::new(&root)).await?,
        index_size: size_with_wal(&live_file(Path::new(&root), "index")),
        backups: list(&folder)?,
        folder: folder.to_string_lossy().into_owned(),
    })
}

#[tauri::command]
pub async fn data_backup_now(app: AppHandle, root: String) -> Result<(), String> {
    let folder = backup_folder(&app, &root)?;
    let _running = RUNNING.lock().await;
    create(Path::new(&root), &folder, Kind::Manual, now_ms()).await.map(drop)
}

/// The daily backup: does nothing while the newest one is recent.
#[tauri::command]
pub async fn data_backup_if_due(app: AppHandle, root: String) -> Result<(), String> {
    let folder = backup_folder(&app, &root)?;
    let _running = RUNNING.lock().await;
    let now = now_ms();
    if !is_due(&list(&folder)?, now) {
        return Ok(());
    }
    create(Path::new(&root), &folder, Kind::Daily, now).await.map(drop)
}

/// Puts a backup's data back, after backing up what is there now. The caller must have closed its
/// connections to the databases, and must reload afterwards.
#[tauri::command]
pub async fn data_restore(app: AppHandle, root: String, id: String) -> Result<(), String> {
    let folder = backup_folder(&app, &root)?;
    let _running = RUNNING.lock().await;
    restore(Path::new(&root), &folder, &id, now_ms()).await
}

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis() as u64
}

fn is_due(backups: &[Backup], now: u64) -> bool {
    // A date in the future (a changed clock) doesn't count, or it would hold backups off until then.
    !backups.iter().any(|backup| backup.created_ms <= now && now - backup.created_ms < DUE_AFTER.as_millis() as u64)
}

/// `<app data>/backups/<vault name>-<hash of its path>`: two vaults with one name stay apart.
fn backup_folder(app: &AppHandle, root: &str) -> Result<PathBuf, String> {
    let app_data = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let name = Path::new(root).file_name().unwrap_or_default().to_string_lossy();
    // FNV-1a: std's hasher may change between Rust versions, which would orphan every backup.
    let hash = root.bytes().fold(0xcbf2_9ce4_8422_2325_u64, |hash, byte| (hash ^ u64::from(byte)).wrapping_mul(0x100_0000_01b3));
    Ok(app_data.join("backups").join(format!("{name}-{hash:016x}")))
}

fn live_file(root: &Path, store: &str) -> PathBuf {
    root.join(".auxin").join(format!("{store}.sqlite"))
}

fn size_with_wal(file: &Path) -> u64 {
    let wal = PathBuf::from(format!("{}-wal", file.display()));
    [file, &wal].iter().filter_map(|path| fs::metadata(path).ok()).map(|meta| meta.len()).sum()
}

fn describe(what: &str, path: &Path, error: impl std::fmt::Display) -> String {
    format!("{what} \"{}\": {error}", path.display())
}

async fn open(file: &Path) -> Result<SqliteConnection, String> {
    open_with(file, false).await
}

async fn open_with(file: &Path, is_created: bool) -> Result<SqliteConnection, String> {
    let options = SqliteConnectOptions::new().filename(file).create_if_missing(is_created).foreign_keys(false).busy_timeout(BUSY_TIMEOUT);
    SqliteConnection::connect_with(&options).await.map_err(|e| describe("couldn't open", file, e))
}

async fn run(db: &mut SqliteConnection, sql: &str) -> Result<(), String> {
    sqlx::query(sql).execute(db).await.map(drop).map_err(|e| e.to_string())
}

async fn attach(db: &mut SqliteConnection, file: &Path) -> Result<(), String> {
    sqlx::query("ATTACH DATABASE ? AS source")
        .bind(file.to_string_lossy().into_owned())
        .execute(db)
        .await
        .map(drop)
        .map_err(|e| describe("couldn't open", file, e))
}

async fn count(db: &mut SqliteConnection, sql: &str) -> Result<i64, String> {
    sqlx::query_scalar(sql).fetch_one(db).await.map_err(|e| e.to_string())
}

async fn has_table(db: &mut SqliteConnection, table: &str) -> Result<bool, String> {
    let found: i64 = sqlx::query_scalar("SELECT count(*) FROM sqlite_master WHERE type = 'table' AND name = ?")
        .bind(table)
        .fetch_one(db)
        .await
        .map_err(|e| e.to_string())?;
    Ok(found > 0)
}

async fn live_stores(root: &Path) -> Result<Vec<Store>, String> {
    let mut stores = Vec::new();
    for (id, counting) in WHOLE_FILES {
        let file = live_file(root, id);
        if file.is_file() {
            let count = count(&mut open(&file).await?, counting).await?;
            stores.push(Store { id: id.into(), count, size: Some(size_with_wal(&file)) });
        }
    }
    let index = live_file(root, "index");
    if index.is_file() {
        let mut db = open(&index).await?;
        if has_table(&mut db, INDEX_TABLES[0]).await? {
            stores.push(Store { id: STICKY.into(), count: count(&mut db, STICKY_COUNT).await?, size: None });
        }
    }
    Ok(stores)
}

fn list(folder: &Path) -> Result<Vec<Backup>, String> {
    let entries = match fs::read_dir(folder) {
        Ok(entries) => entries,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(error) => return Err(describe("couldn't read", folder, error)),
    };
    // Anything that isn't a finished backup is passed over.
    let mut backups: Vec<Backup> = entries.flatten().filter_map(|entry| read_backup(&entry.path())).collect();
    backups.sort_by_key(|backup| std::cmp::Reverse(backup.created_ms));
    Ok(backups)
}

fn read_backup(dir: &Path) -> Option<Backup> {
    let id = dir.file_name()?.to_str()?.to_owned();
    let (ms, kind) = id.split_once('-')?;
    let created_ms = ms.parse().ok()?;
    let kind = Kind::ALL.into_iter().find(|candidate| candidate.name() == kind)?;
    let stores = serde_json::from_slice(&fs::read(dir.join(MANIFEST)).ok()?).ok()?;
    Some(Backup { id, created_ms, kind, stores })
}

/// Written under a temporary name and renamed when complete, so a crash can't leave half a backup in the list.
async fn create(root: &Path, folder: &Path, kind: Kind, now: u64) -> Result<Option<String>, String> {
    let id = format!("{now}-{}", kind.name());
    let partial = folder.join(format!("{PARTIAL_PREFIX}{id}"));
    fs::create_dir_all(&partial).map_err(|e| describe("couldn't create", &partial, e))?;
    let written = write_stores(root, &partial).await;
    let is_empty = matches!(&written, Ok(stores) if stores.is_empty());
    if written.is_err() || is_empty {
        fs::remove_dir_all(&partial).map_err(|e| describe("couldn't remove", &partial, e))?;
        return written.map(|_| None); // a new vault has nothing to back up yet
    }
    let manifest = serde_json::to_vec_pretty(&written?).map_err(|e| e.to_string())?;
    fs::write(partial.join(MANIFEST), manifest).map_err(|e| describe("couldn't write", &partial, e))?;
    let done = folder.join(&id);
    fs::rename(&partial, &done).map_err(|e| describe("couldn't finish", &done, e))?;
    prune(folder, kind)?;
    Ok(Some(id))
}

async fn write_stores(root: &Path, to: &Path) -> Result<Vec<Store>, String> {
    let mut stores = Vec::new();
    for (id, counting) in WHOLE_FILES {
        let source = live_file(root, id);
        if !source.is_file() {
            continue;
        }
        let copy = to.join(format!("{id}.sqlite"));
        // One consistent snapshot, whatever is being written meanwhile.
        sqlx::query("VACUUM INTO ?")
            .bind(copy.to_string_lossy().into_owned())
            .execute(&mut open(&source).await?)
            .await
            .map_err(|e| describe("couldn't back up", &source, e))?;
        stores.push(checked(id, &copy, counting).await?);
    }
    let copy = to.join(format!("{STICKY}.sqlite"));
    if copy_sticky_out(&live_file(root, "index"), &copy).await? {
        stores.push(checked(STICKY, &copy, STICKY_COUNT).await?);
    }
    Ok(stores)
}

/// Reads the finished copy back: a backup that can't be read is no backup.
async fn checked(id: &str, copy: &Path, counting: &str) -> Result<Store, String> {
    let mut db = open(copy).await?;
    check_intact(&mut db, copy).await?;
    let count = count(&mut db, counting).await?;
    let size = fs::metadata(copy).map_err(|e| describe("couldn't read", copy, e))?.len();
    Ok(Store { id: id.into(), count, size: Some(size) })
}

async fn check_intact(db: &mut SqliteConnection, file: &Path) -> Result<(), String> {
    let result: String = sqlx::query_scalar("PRAGMA quick_check(1)").fetch_one(db).await.map_err(|e| describe("couldn't check", file, e))?;
    if result == "ok" { Ok(()) } else { Err(describe("damaged data in", file, result)) }
}

/// Returns whether there were sticky tables to copy.
async fn copy_sticky_out(index: &Path, copy: &Path) -> Result<bool, String> {
    if !index.is_file() || !has_table(&mut open(index).await?, INDEX_TABLES[0]).await? {
        return Ok(false);
    }
    let mut db = open_with(copy, true).await?;
    attach(&mut db, index).await?;
    run(&mut db, "BEGIN").await?; // every table from the same moment
    for table in INDEX_TABLES {
        run(&mut db, &format!("CREATE TABLE main.{table} AS SELECT * FROM source.{table}")).await?;
    }
    run(&mut db, "COMMIT").await?;
    db.close().await.map_err(|e| e.to_string())?;
    Ok(true)
}

fn prune(folder: &Path, kind: Kind) -> Result<(), String> {
    let Some(keep) = kind.keep() else { return Ok(()) };
    for old in list(folder)?.iter().filter(|backup| backup.kind == kind).skip(keep) {
        let dir = folder.join(&old.id);
        fs::remove_dir_all(&dir).map_err(|e| describe("couldn't remove the old backup", &dir, e))?;
    }
    Ok(())
}

async fn restore(root: &Path, folder: &Path, id: &str, now: u64) -> Result<(), String> {
    // Only ids from the list, so the id can't point anywhere else.
    let backup = list(folder)?.into_iter().find(|backup| backup.id == id).ok_or("That backup no longer exists.")?;
    let dir = folder.join(&backup.id);
    let has = |store: &str| backup.stores.iter().any(|saved| saved.id == store);
    let files: Vec<(PathBuf, PathBuf)> = WHOLE_FILES
        .iter()
        .filter(|(store, _)| has(store))
        .map(|(store, _)| (dir.join(format!("{store}.sqlite")), live_file(root, store)))
        .collect();
    let sticky = has(STICKY).then(|| dir.join(format!("{STICKY}.sqlite")));

    // Everything that can fail comes before the first change.
    for file in files.iter().map(|(saved, _)| saved).chain(sticky.as_ref()) {
        check_intact(&mut open(file).await?, file).await?;
    }
    create(root, folder, Kind::BeforeRestore, now).await?;
    for (_, live) in &files {
        release(live).await?;
    }
    let mut staged = Vec::new();
    for (saved, live) in &files {
        let temporary = PathBuf::from(format!("{}.restoring", live.display()));
        fs::copy(saved, &temporary).map_err(|e| describe("couldn't copy", saved, e))?;
        fs::File::open(&temporary).and_then(|file| file.sync_all()).map_err(|e| describe("couldn't save", &temporary, e))?;
        staged.push((temporary, live));
    }
    if let Some(saved) = &sticky {
        copy_sticky_in(saved, &live_file(root, "index")).await?;
    }
    for (temporary, live) in staged {
        fs::rename(&temporary, live).map_err(|e| describe("couldn't replace", live, e))?;
    }
    Ok(())
}

/// Makes sure nobody has the file open and folds its write-ahead log in. Leaving WAL mode needs the file
/// to itself, so it fails while any connection remains; a leftover log would corrupt the restored file.
async fn release(live: &Path) -> Result<(), String> {
    if !live.is_file() {
        return Ok(());
    }
    let mut db = open(live).await?;
    let mode = sqlx::query("PRAGMA journal_mode = DELETE").fetch_one(&mut db).await.map(|row| row.get::<String, _>(0));
    db.close().await.map_err(|e| e.to_string())?;
    match mode.as_deref() {
        Ok("delete") => Ok(()),
        _ => Err(format!("\"{}\" is still in use, so nothing was restored. Try again in a moment.", live.display())),
    }
}

/// Replaces the sticky notes inside the live index in one transaction. Only columns both sides have are
/// copied, so a backup from before a schema change still fits.
async fn copy_sticky_in(saved: &Path, index: &Path) -> Result<(), String> {
    let mut db = open(index).await?;
    attach(&mut db, saved).await?;
    run(&mut db, "BEGIN IMMEDIATE").await?;
    // An error drops the connection, which rolls everything back.
    for table in INDEX_TABLES {
        let columns: Vec<String> = sqlx::query_scalar(
            "SELECT '\"' || name || '\"' FROM pragma_table_info(?1, 'main') WHERE name IN (SELECT name FROM pragma_table_info(?1, 'source'))",
        )
        .bind(table)
        .fetch_all(&mut db)
        .await
        .map_err(|e| e.to_string())?;
        let columns = columns.join(", ");
        run(&mut db, &format!("DELETE FROM main.{table}")).await?;
        run(&mut db, &format!("INSERT INTO main.{table} ({columns}) SELECT {columns} FROM source.{table}")).await?;
    }
    run(&mut db, "COMMIT").await
}

#[cfg(test)]
#[path = "data_backup_tests.rs"]
mod tests;
