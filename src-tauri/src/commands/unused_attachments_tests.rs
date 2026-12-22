use super::*;
use std::cell::RefCell;

struct Vault(PathBuf);

impl Vault {
    fn new(files: &[(&str, &str)]) -> Self {
        let vault = Vault(std::env::temp_dir().join(format!("auxin-unused-{}", uuid::Uuid::new_v4())));
        fs::create_dir_all(&vault.0).unwrap();
        for (path, text) in files {
            vault.write(path, text.as_bytes());
        }
        vault
    }
    fn write(&self, path: &str, bytes: &[u8]) {
        let file = self.0.join(path);
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(file, bytes).unwrap();
    }
    /// As if every file were a day old.
    fn scan(&self) -> Result<Vec<String>, String> {
        find_unused(&self.0, &[], tomorrow()).map(|files| files.into_iter().map(|file| file.path).collect())
    }
}

impl Drop for Vault {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn tomorrow() -> SystemTime {
    SystemTime::now() + Duration::from_secs(24 * 60 * 60)
}

const PNG: &str = "\u{0}png";

#[test]
fn lists_only_unmentioned_files_in_attachments_folders() {
    let vault = Vault::new(&[
        ("note.md", "![](attachments/used.png)"),
        ("attachments/used.png", PNG),
        ("attachments/unused.png", PNG),
        ("attachments/paper.pdf", PNG),
        ("attachments/kept.md", "a note"),
        ("attachments/.DS_Store", PNG),
        ("Lab/p/attachments/lab-unused.png", PNG),
        ("Trash/attachments/binned.png", PNG),
        ("loose.png", PNG),
    ]);
    assert_eq!(vault.scan().unwrap(), ["Lab/p/attachments/lab-unused.png", "attachments/unused.png"]);
}

#[test]
fn every_place_that_can_link_an_attachment_counts() {
    let vault = Vault::new(&[
        ("deep/er/note.md", "![[wiki.png|300]]"),
        ("board.axcanvas", r#"{"path":"attachments/canvas.png"}"#),
        ("page.axdoc", r#"{"src":"attachments/doc.png"}"#),
        ("Lab/p/log/2026-12-01.md", "![](../attachments/lab.png)"),
        ("Trash/old.md", "![](attachments/binned-note.png)"),
        ("page.html", "<img src='attachments/html.png'>"),
        (".auxin/planner.sqlite", "SQLite\u{0} ![](attachments/planner.png)"),
        (".auxin/index.sqlite", "stale copy: attachments/stale.png"),
    ]);
    for name in ["wiki", "canvas", "doc", "binned-note", "html", "planner", "stale"] {
        vault.write(&format!("attachments/{name}.png"), PNG.as_bytes());
    }
    vault.write("Lab/p/attachments/lab.png", PNG.as_bytes());
    assert_eq!(vault.scan().unwrap(), ["attachments/stale.png"]);
}

#[test]
fn escaped_and_reencoded_names_still_match() {
    let names = ["my shot (1).png", "caf\u{e9}.png", "a_b.png", "R&D.png", "50%.png", "Upper.PNG", "Shot 3.04\u{202f}PM.png", "\u{1f600}.png", "\u{ff}x.png"];
    let vault = Vault::new(&[(
        "note.md",
        "![](attachments/my%20shot%20%281%29.png) cafe\u{301}.png a\\_b.png R&amp;D.png attachments/50%25.png upper.png Shot 3.04 PM.png \\ud83d\\ude00.png \\u00ffx.png",
    )]);
    for name in names {
        vault.write(&format!("attachments/{name}"), PNG.as_bytes());
    }
    assert_eq!(vault.scan().unwrap(), Vec::<String>::new());
}

#[test]
fn a_link_to_a_subfolder_keeps_its_files() {
    let vault = Vault::new(&[
        ("note.md", "[data](attachments/run%201/)"),
        ("attachments/run 1/a.png", PNG),
        ("attachments/run 2/b.png", PNG),
    ]);
    assert_eq!(vault.scan().unwrap(), ["attachments/run 2/b.png"]);
}

#[test]
fn a_name_inside_another_name_counts_for_both() {
    let vault = Vault::new(&[
        ("note.md", "![](attachments/pasted-image.png)"),
        ("attachments/pasted-image.png", PNG),
        ("attachments/image.png", PNG),
    ]);
    assert_eq!(vault.scan().unwrap(), Vec::<String>::new());
}

#[test]
fn biggest_files_come_first() {
    let vault = Vault::new(&[("attachments/a.png", "1"), ("attachments/b.png", "333"), ("attachments/c.png", "22")]);
    assert_eq!(vault.scan().unwrap(), ["attachments/b.png", "attachments/c.png", "attachments/a.png"]);
}

#[test]
fn new_files_are_kept() {
    let vault = Vault::new(&[("attachments/just-pasted.png", PNG)]);
    assert_eq!(find_unused(&vault.0, &[], SystemTime::now()).unwrap(), []);
}

#[test]
fn an_offloaded_note_stops_the_scan() {
    let vault = Vault::new(&[(".note.md.icloud", ""), ("attachments/a.png", PNG)]);
    assert!(vault.scan().unwrap_err().contains("not downloaded"));
}

#[cfg(unix)]
#[test]
fn an_unreadable_note_stops_the_scan() {
    use std::os::unix::fs::PermissionsExt;
    let vault = Vault::new(&[("note.md", "![](attachments/a.png)"), ("attachments/a.png", PNG)]);
    fs::set_permissions(vault.0.join("note.md"), fs::Permissions::from_mode(0o000)).unwrap();
    assert!(vault.scan().unwrap_err().contains("couldn't be read"));
}

#[cfg(unix)]
#[test]
fn symlinked_notes_count_but_symlinked_files_are_never_removed() {
    use std::os::unix::fs::symlink;
    let outside = Vault::new(&[("note.md", "![](attachments/used.png)"), ("far.png", PNG)]);
    let vault = Vault::new(&[("attachments/used.png", PNG)]);
    symlink(&outside.0, vault.0.join("linked")).unwrap();
    symlink(&vault.0, vault.0.join("loop")).unwrap();
    symlink(outside.0.join("far.png"), vault.0.join("attachments/far.png")).unwrap();
    symlink(&outside.0, vault.0.join("attachments/folder")).unwrap();
    assert_eq!(vault.scan().unwrap(), Vec::<String>::new());
}

#[test]
fn trashes_only_listed_files_that_are_still_unused() {
    let vault = Vault::new(&[("attachments/a.png", PNG), ("attachments/b.png", PNG), ("attachments/unlisted.png", PNG), ("note.md", "")]);
    vault.write("note.md", b"now links attachments/b.png");
    let asked = ["attachments/a.png", "attachments/b.png", "../escape.png", "note.md"].map(String::from);
    let trashed = RefCell::new(Vec::new());
    let reported = RefCell::new(Vec::new());
    let unused = find_unused(&vault.0, &[], tomorrow()).unwrap();
    let outcome = trash_unused(&vault.0, &asked, unused, false, |path| {
        trashed.borrow_mut().push(path.to_path_buf());
        Ok(())
    }, |done| reported.borrow_mut().push(done));
    assert_eq!(*reported.borrow(), [0, 1, 2, 3, 4]);
    assert_eq!(*trashed.borrow(), [vault.0.join("attachments/a.png")]);
    assert_eq!((outcome.trashed, outcome.skipped, outcome.errors.len()), (vec![asked[0].clone()], 3, 0));
}

#[test]
fn chat_images_are_marked_and_kept_on_request() {
    let vault = Vault::new(&[
        ("attachments/pasted-image.png", PNG),
        ("attachments/pasted-image-1.png", PNG),
        ("attachments/orphan.png", PNG),
    ]);
    let root = vault.0.display();
    let line = format!(r#"{{"text":"see '{root}/attachments/pasted-image.png' and '/other/vault/attachments/orphan.png'"}}"#);
    let chats = Vault::new(&[("project/nested/chat.jsonl", &line)]);
    let dirs = [chats.0.clone(), chats.0.join("missing")];
    let unused = find_unused(&vault.0, &dirs, tomorrow()).unwrap();
    let marks: Vec<_> = unused.iter().map(|file| (file.path.as_str(), file.in_chat)).collect();
    assert_eq!(marks, [("attachments/orphan.png", false), ("attachments/pasted-image-1.png", false), ("attachments/pasted-image.png", true)]);

    let asked: Vec<String> = unused.iter().map(|file| file.path.clone()).collect();
    let keeping = trash_unused(&vault.0, &asked, unused.clone(), true, |_| Ok(()), |_| {});
    let all = trash_unused(&vault.0, &asked, unused, false, |_| Ok(()), |_| {});
    assert_eq!((keeping.trashed.len(), keeping.skipped, all.trashed.len()), (2, 1, 3));
}

#[test]
fn pdfs_are_not_read_as_text() {
    let vault = Vault::new(&[("paper.pdf", "%PDF-1.7 text without a zero byte")]);
    assert_eq!(read_text(&vault.0.join("paper.pdf"), "paper.pdf").unwrap(), None);
}

/// Read-only timing of the full scan: AUXIN_SCAN_VAULT=<folder> cargo test real_vault -- --ignored --nocapture
#[test]
#[ignore = "needs AUXIN_SCAN_VAULT"]
fn real_vault_scan_time() {
    let Ok(root) = std::env::var("AUXIN_SCAN_VAULT") else { return };
    let home = PathBuf::from(std::env::var("HOME").unwrap());
    let started = std::time::Instant::now();
    let unused = find_unused(Path::new(&root), &[], SystemTime::now()).unwrap();
    eprintln!("vault only: {:?}", started.elapsed());
    let app_data = home.join("Library/Application Support/com.oneash.auxin");
    let with_chats = find_unused(Path::new(&root), &history_dirs(&app_data, &home), SystemTime::now()).unwrap();
    let size = |files: &[UnusedAttachment]| files.iter().map(|file| file.size).sum::<u64>() / 1_000_000;
    let in_chat: Vec<_> = with_chats.iter().filter(|file| file.in_chat).cloned().collect();
    eprintln!("both scans: {:?}; {} unused, {} MB; {} of them in chats, {} MB", started.elapsed(), unused.len(), size(&unused), in_chat.len(), size(&in_chat));
}

/// Read-only timing over this machine's real histories.
#[test]
#[ignore = "reads the user's chat histories; run with --ignored"]
fn chat_history_scan_time() {
    let home = PathBuf::from(std::env::var("HOME").unwrap());
    let started = std::time::Instant::now();
    find_in_chats(Path::new("/no/such/vault"), &["x.png"], &history_dirs(Path::new("/nope"), &home)).unwrap();
    eprintln!("histories read in {:?}", started.elapsed());
}

/// Goes through the real Trash, then removes its own file from there.
#[cfg(target_os = "macos")]
#[test]
#[ignore = "touches the user's Trash; run with --ignored"]
fn moves_a_file_to_the_system_trash() {
    let vault = Vault::new(&[("attachments/auxin-trash-test.png", PNG)]);
    let file = vault.0.join("attachments/auxin-trash-test.png");
    let landed = trash_item(&file).unwrap().expect("macOS reports the new place");
    assert!(!file.exists() && landed.exists());
    fs::remove_file(landed).unwrap();
}
