use crate::vault_files::is_vault_file;
use serde::Serialize;
use std::fs;
use std::path::Path;
use std::time::UNIX_EPOCH;

#[derive(Serialize)]
pub struct VaultFile {
    pub path: String,
    pub modified_ms: u64,
    pub size: u64,
}

/// Full recursive walk of the vault, returning every tracked file's (`.md`,
/// `.axcanvas`) path, mtime, and size — no file contents are read. This is
/// the cheap "what's out there" pass reconciliation uses to decide which
/// files actually need reparsing.
#[tauri::command(async)]
pub fn list_vault_files(root: String) -> Result<Vec<VaultFile>, String> {
    let mut files = Vec::new();
    walk(Path::new(&root), &mut files, &mut None).map_err(|e| e.to_string())?;
    Ok(files)
}

/// Every directory in the vault, tracked-file-less ones included — folders are
/// otherwise only known indirectly through note paths, which misses a
/// freshly created empty one. Same walk/skip rules as `list_vault_files`
/// (plus the `attachments/` folder, which is app-managed storage rather
/// than something the user organized notes into).
#[tauri::command(async)]
pub fn list_vault_folders(root: String) -> Result<Vec<String>, String> {
    let mut files = Vec::new();
    let mut folders = Some(Vec::new());
    walk(Path::new(&root), &mut files, &mut folders).map_err(|e| e.to_string())?;
    Ok(folders.unwrap_or_default())
}

fn walk(dir: &Path, files: &mut Vec<VaultFile>, folders: &mut Option<Vec<String>>) -> std::io::Result<()> {
    let entries = match fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(_) => return Ok(()), // vault root or subdir vanished mid-walk; skip, not fatal
    };

    for entry in entries {
        let entry = entry?;
        let path = entry.path();
        let file_name = entry.file_name();
        let file_name = file_name.to_string_lossy();

        // Skips .auxin/ (the index), .git/, and other dotfiles/dotdirs.
        if file_name.starts_with('.') {
            continue;
        }

        if path.is_dir() {
            if file_name != "attachments" {
                if let Some(folders) = folders {
                    folders.push(path.to_string_lossy().to_string());
                }
            }
            walk(&path, files, folders)?;
        } else if is_vault_file(&path) {
            let metadata = entry.metadata()?;
            let modified_ms = metadata
                .modified()?
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_millis() as u64;
            files.push(VaultFile {
                path: path.to_string_lossy().to_string(),
                modified_ms,
                size: metadata.len(),
            });
        }
    }
    Ok(())
}

/// Total bytes on disk under the vault folder — everything, hidden folders
/// (the `.auxin` index, `.git`) included, like Finder's folder size. Symlinks
/// are counted as links, not followed, so a link out of the vault can't loop
/// or inflate the total.
#[tauri::command]
pub async fn vault_size(root: String) -> Result<u64, String> {
    tauri::async_runtime::spawn_blocking(move || dir_size(Path::new(&root)))
        .await
        .map_err(|e| e.to_string())
}

fn dir_size(dir: &Path) -> u64 {
    let Ok(entries) = fs::read_dir(dir) else { return 0 }; // vanished or unreadable: count nothing
    entries
        .flatten()
        .map(|entry| match entry.metadata() {
            Ok(meta) if meta.is_dir() => dir_size(&entry.path()),
            Ok(meta) => meta.len(),
            Err(_) => 0,
        })
        .sum()
}

#[cfg(test)]
mod tests {
    use super::dir_size;
    use std::fs;

    #[test]
    fn sums_nested_and_hidden_files() {
        let root = std::env::temp_dir().join(format!("auxin-dir-size-{}", std::process::id()));
        fs::create_dir_all(root.join(".hidden/sub")).unwrap();
        fs::write(root.join("a.md"), [0u8; 10]).unwrap();
        fs::write(root.join(".hidden/sub/b.bin"), [0u8; 32]).unwrap();
        assert_eq!(dir_size(&root), 42);
        fs::remove_dir_all(&root).unwrap();
    }
}
