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

/// Bytes on disk per kind of file. The fields add up to the whole folder.
#[derive(Serialize, Default, Debug, PartialEq)]
pub struct VaultUsage {
    /// `.md` and `.axdoc`.
    notes: u64,
    canvases: u64,
    /// Anywhere in the vault, `attachments/` included.
    pdfs: u64,
    /// The rest of any `attachments/` folder.
    attachments: u64,
    /// Everything else, hidden folders (`.auxin`, `.git`) included.
    other: u64,
}

/// What the vault folder takes up on disk — everything, hidden folders
/// included, so the total matches Finder's folder size. Symlinks are counted
/// as links, not followed, so a link out of the vault can't loop or inflate
/// the total.
#[tauri::command]
pub async fn vault_usage(root: String) -> Result<VaultUsage, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut usage = VaultUsage::default();
        add_usage(Path::new(&root), Area::Vault, &mut usage);
        usage
    })
    .await
    .map_err(|e| e.to_string())
}

/// Which kind of folder a file sits in, inherited by its subfolders.
#[derive(Clone, Copy, PartialEq)]
enum Area {
    Vault,
    Attachments,
    Hidden,
}

fn add_usage(dir: &Path, area: Area, usage: &mut VaultUsage) {
    let Ok(entries) = fs::read_dir(dir) else { return }; // vanished or unreadable: count nothing
    for entry in entries.flatten() {
        let Ok(meta) = entry.metadata() else { continue };
        let name = entry.file_name();
        let name = name.to_string_lossy();
        let entry_area = if name.starts_with('.') { Area::Hidden } else { area };
        if meta.is_dir() {
            let is_attachments = entry_area == Area::Vault && name == "attachments";
            add_usage(&entry.path(), if is_attachments { Area::Attachments } else { entry_area }, usage);
        } else {
            *usage_slot(&entry.path(), entry_area, usage) += meta.len();
        }
    }
}

fn usage_slot<'a>(path: &Path, area: Area, usage: &'a mut VaultUsage) -> &'a mut u64 {
    if area == Area::Hidden {
        return &mut usage.other;
    }
    let extension = path.extension().unwrap_or_default().to_string_lossy().to_lowercase();
    match extension.as_str() {
        "md" | "axdoc" => &mut usage.notes,
        "axcanvas" => &mut usage.canvases,
        "pdf" => &mut usage.pdfs,
        _ if area == Area::Attachments => &mut usage.attachments,
        _ => &mut usage.other,
    }
}

#[cfg(test)]
mod tests {
    use super::{add_usage, Area, VaultUsage};
    use std::fs;

    #[test]
    fn splits_vault_bytes_by_kind() {
        let root = std::env::temp_dir().join(format!("auxin-vault-usage-{}", std::process::id()));
        for (path, size) in [
            ("a.md", 1),
            ("sub/b.axdoc", 2),
            ("c.axcanvas", 4),
            ("sub/d.PDF", 8),
            ("attachments/e.pdf", 16),
            ("attachments/f.png", 32),
            ("Lab/p/attachments/deep/g.png", 64),
            ("h.csv", 128),
            (".auxin/trash/i.md", 256),
            ("attachments/.DS_Store", 512),
        ] {
            let file = root.join(path);
            fs::create_dir_all(file.parent().unwrap()).unwrap();
            fs::write(file, vec![0u8; size]).unwrap();
        }
        let mut usage = VaultUsage::default();
        add_usage(&root, Area::Vault, &mut usage);
        fs::remove_dir_all(&root).unwrap();
        assert_eq!(usage, VaultUsage { notes: 3, canvases: 4, pdfs: 24, attachments: 96, other: 896 });
    }
}
