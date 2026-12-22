use super::*;

const HOUR_MS: u64 = 60 * 60 * 1000;

struct Setup {
    base: PathBuf,
    root: PathBuf,
    folder: PathBuf,
}

impl Drop for Setup {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.base);
    }
}

async fn script(file: &Path, sql: &str) {
    sqlx::raw_sql(sql).execute(&mut open_with(file, true).await.unwrap()).await.unwrap();
}

async fn setup() -> Setup {
    let base = std::env::temp_dir().join(format!("auxin-backup-{}", uuid::Uuid::new_v4()));
    let root = base.join("vault's name"); // a quote, as real folders have
    fs::create_dir_all(root.join(".auxin")).unwrap();
    script(&live_file(&root, "planner"), "PRAGMA journal_mode=WAL; CREATE TABLE nodes (title TEXT); INSERT INTO nodes VALUES ('old'); PRAGMA user_version = 13;").await;
    script(&live_file(&root, "health"), "CREATE TABLE habit_logs (id); CREATE TABLE sleep_entries (id); INSERT INTO habit_logs VALUES (1), (2); INSERT INTO sleep_entries VALUES (1);").await;
    script(
        &live_file(&root, "index"),
        "CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT); INSERT INTO meta VALUES ('workspaces', 'old');
         CREATE TABLE notes (id); INSERT INTO notes VALUES ('derived');
         CREATE TABLE sticky_notes (id TEXT PRIMARY KEY, content TEXT, color TEXT DEFAULT 'yellow');
         CREATE TABLE sticky_note_items (id TEXT PRIMARY KEY, note_id TEXT REFERENCES sticky_notes(id) ON DELETE CASCADE);
         INSERT INTO sticky_notes (id, content) VALUES ('a', 'old'); INSERT INTO sticky_note_items VALUES ('i', 'a');",
    )
    .await;
    Setup { folder: base.join("backups"), base, root }
}

async fn text(file: &Path, sql: &str) -> String {
    sqlx::query_scalar(sql).fetch_one(&mut open(file).await.unwrap()).await.unwrap()
}

#[tokio::test]
async fn a_backup_restores_every_store_and_saves_the_current_data_first() {
    let s = setup().await;
    let (planner, index) = (live_file(&s.root, "planner"), live_file(&s.root, "index"));
    let id = create(&s.root, &s.folder, Kind::Manual, 1000).await.unwrap().unwrap();
    script(&planner, "UPDATE nodes SET title = 'new'; INSERT INTO nodes VALUES ('extra'); PRAGMA user_version = 14;").await;
    script(&index, "UPDATE meta SET value = 'new'; UPDATE sticky_notes SET content = 'new'; DELETE FROM sticky_note_items; ALTER TABLE sticky_notes ADD COLUMN later TEXT;").await;

    restore(&s.root, &s.folder, &id, 2000).await.unwrap();

    assert_eq!(text(&planner, "SELECT group_concat(title) FROM nodes").await, "old");
    assert_eq!(text(&planner, "SELECT user_version || '' FROM pragma_user_version").await, "13");
    assert_eq!(text(&index, "SELECT content FROM sticky_notes").await, "old");
    assert_eq!(text(&index, "SELECT note_id FROM sticky_note_items").await, "a");
    assert_eq!(text(&index, "SELECT value FROM meta").await, "old");
    assert_eq!(text(&index, "SELECT id FROM notes").await, "derived");
    let backups = list(&s.folder).unwrap();
    assert_eq!(backups.iter().map(|b| b.kind).collect::<Vec<_>>(), [Kind::BeforeRestore, Kind::Manual]);
    assert_eq!(text(&s.folder.join(&backups[0].id).join("planner.sqlite"), "SELECT group_concat(title) FROM nodes").await, "new,extra");
}

#[tokio::test]
async fn unwritten_wal_changes_are_in_the_backup_and_counts_are_recorded() {
    let s = setup().await;
    let mut writer = open(&live_file(&s.root, "planner")).await.unwrap();
    run(&mut writer, "INSERT INTO nodes VALUES ('in the log')").await.unwrap();
    create(&s.root, &s.folder, Kind::Daily, 1000).await.unwrap();
    let counts: Vec<_> = list(&s.folder).unwrap()[0].stores.iter().map(|store| (store.id.clone(), store.count)).collect();
    assert_eq!(counts, [("planner".to_string(), 2), ("health".into(), 3), ("sticky".into(), 1)]);
}

#[tokio::test]
async fn a_database_in_use_stops_the_restore_before_anything_changes() {
    let s = setup().await;
    let planner = live_file(&s.root, "planner");
    let id = create(&s.root, &s.folder, Kind::Manual, 1000).await.unwrap().unwrap();
    let mut user = open(&planner).await.unwrap();
    run(&mut user, "UPDATE nodes SET title = 'new'").await.unwrap();
    script(&live_file(&s.root, "index"), "UPDATE sticky_notes SET content = 'new'").await;

    assert!(restore(&s.root, &s.folder, &id, 2000).await.unwrap_err().contains("still in use"));
    assert_eq!(text(&planner, "SELECT title FROM nodes").await, "new");
    assert_eq!(text(&live_file(&s.root, "index"), "SELECT content FROM sticky_notes").await, "new");
}

#[tokio::test]
async fn a_damaged_or_unknown_backup_changes_nothing() {
    let s = setup().await;
    let id = create(&s.root, &s.folder, Kind::Manual, 1000).await.unwrap().unwrap();
    fs::write(s.folder.join(&id).join("planner.sqlite"), "not a database at all, just some text").unwrap();
    assert!(restore(&s.root, &s.folder, &id, 2000).await.is_err());
    assert!(restore(&s.root, &s.folder, "../elsewhere", 2000).await.is_err());
    assert_eq!(text(&live_file(&s.root, "planner"), "SELECT title FROM nodes").await, "old");
    assert_eq!(list(&s.folder).unwrap().len(), 1);
}

#[tokio::test]
async fn keeps_seven_daily_backups_and_every_manual_one() {
    let s = setup().await;
    for n in 0..9 {
        create(&s.root, &s.folder, Kind::Manual, 100 + n).await.unwrap();
        create(&s.root, &s.folder, Kind::Daily, 200 + n).await.unwrap();
    }
    let of = |kind| list(&s.folder).unwrap().iter().filter(|b| b.kind == kind).map(|b| b.created_ms).collect::<Vec<_>>();
    assert_eq!(of(Kind::Daily), [208, 207, 206, 205, 204, 203, 202]);
    assert_eq!(of(Kind::Manual).len(), 9);
}

#[tokio::test]
async fn a_vault_without_databases_makes_no_backup() {
    let s = setup().await;
    let empty = s.base.join("empty");
    assert_eq!(create(&empty, &s.folder, Kind::Daily, 1000).await.unwrap(), None);
    assert_eq!(fs::read_dir(&s.folder).unwrap().count(), 0);
}

#[test]
fn due_when_the_newest_backup_is_old_or_from_the_future() {
    let at = |created_ms| vec![Backup { id: String::new(), created_ms, kind: Kind::Manual, stores: vec![] }];
    let now = 1000 * HOUR_MS;
    assert!(is_due(&[], now));
    assert!(is_due(&at(now - 21 * HOUR_MS), now));
    assert!(is_due(&at(now + HOUR_MS), now));
    assert!(!is_due(&at(now - 2 * HOUR_MS), now));
}

/// `AUXIN_DATA_COPY=<a copy of a vault> cargo test --lib real_data -- --ignored --nocapture`. Changes the copy.
#[tokio::test]
#[ignore]
async fn real_data_survives_a_round_trip() {
    let root = PathBuf::from(std::env::var("AUXIN_DATA_COPY").expect("AUXIN_DATA_COPY"));
    let folder = root.join("backups");
    let before = live_stores(&root).await.unwrap();
    let started = std::time::Instant::now();
    let id = create(&root, &folder, Kind::Manual, 1000).await.unwrap().unwrap();
    println!("backed up in {:?}: {before:?}", started.elapsed());
    script(&live_file(&root, "planner"), "DELETE FROM nodes").await;
    script(&live_file(&root, "health"), "DELETE FROM habit_logs").await;
    script(&live_file(&root, "index"), "DELETE FROM sticky_notes").await;
    restore(&root, &folder, &id, 2000).await.unwrap();
    let counts = |stores: &[Store]| stores.iter().map(|s| (s.id.clone(), s.count)).collect::<Vec<_>>();
    assert_eq!(counts(&live_stores(&root).await.unwrap()), counts(&before));
    for (store, _) in WHOLE_FILES {
        assert_eq!(text(&live_file(&root, store), "SELECT count(*) || '' FROM pragma_foreign_key_check").await, "0");
    }
}
