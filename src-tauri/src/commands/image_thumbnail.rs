//! Small copies of big images for canvas cards: a board of camera originals otherwise decodes to gigabytes.
//! Made with macOS's own `sips` and kept in the app's cache folder; the vault is never written to.

use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;
use tauri::Manager;
use tokio::process::Command;
use tokio::sync::Semaphore;

/// Each `sips` run decodes a whole original (~80 MB for a camera photo).
const MAX_PARALLEL: usize = 3;
/// Formats `sips` can write back. The rest (gif, svg, webp) are shown as they are.
const RESIZABLE: [&str; 3] = ["png", "jpg", "jpeg"];
static SLOTS: Semaphore = Semaphore::const_new(MAX_PARALLEL);

/// Path of a copy of `path` whose shorter edge is `short_edge` px, or None when the original should be
/// shown: already small enough, not resizable, or no `sips` on this system.
#[tauri::command]
pub async fn image_thumbnail(app: tauri::AppHandle, path: String, short_edge: u32) -> Result<Option<String>, String> {
    let cache = app.path().app_cache_dir().map_err(|e| e.to_string())?.join("canvas-thumbnails");
    std::fs::create_dir_all(&cache).map_err(|e| e.to_string())?;
    app.asset_protocol_scope().allow_directory(&cache, false).map_err(|e| e.to_string())?;
    let made = thumbnail(Path::new(&path), short_edge, &cache).await?;
    Ok(made.map(|p| p.to_string_lossy().into_owned()))
}

// ponytail: old thumbnails are never pruned; macOS may clear the cache folder, add a size cap if it grows.
async fn thumbnail(path: &Path, short_edge: u32, cache: &Path) -> Result<Option<PathBuf>, String> {
    let extension = path.extension().and_then(|e| e.to_str()).unwrap_or_default().to_lowercase();
    if !cfg!(target_os = "macos") || !path.is_absolute() || !RESIZABLE.contains(&extension.as_str()) {
        return Ok(None);
    }
    let meta = std::fs::metadata(path).map_err(|e| e.to_string())?;
    let modified = meta.modified().ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map_or(0, |d| d.as_nanos());
    let mut hasher = DefaultHasher::new();
    (path, meta.len(), modified, short_edge).hash(&mut hasher);
    let key = hasher.finish();
    let target = cache.join(format!("{key:016x}.{extension}"));
    if target.is_file() {
        return Ok(Some(target));
    }

    let _slot = SLOTS.acquire().await.map_err(|e| e.to_string())?;
    let Some(long_edge) = pixel_size(path).await?.and_then(|(w, h)| long_edge_for(w, h, short_edge)) else {
        return Ok(None);
    };
    // Renamed into place when done, so a half-written file is never shown.
    let partial = cache.join(format!("{key:016x}-{}.{extension}", uuid::Uuid::new_v4()));
    let output = Command::new("/usr/bin/sips")
        .arg("-Z")
        .arg(long_edge.to_string())
        .arg(path)
        .arg("--out")
        .arg(&partial)
        .output()
        .await
        .map_err(|e| e.to_string())?;
    if !output.status.success() || !partial.is_file() {
        let _ = std::fs::remove_file(&partial);
        return Err(format!("sips failed: {}", String::from_utf8_lossy(&output.stderr)));
    }
    std::fs::rename(&partial, &target).map_err(|e| e.to_string())?;
    Ok(Some(target))
}

async fn pixel_size(path: &Path) -> Result<Option<(u32, u32)>, String> {
    let output = Command::new("/usr/bin/sips")
        .args(["-g", "pixelWidth", "-g", "pixelHeight"])
        .arg(path)
        .output()
        .await
        .map_err(|e| e.to_string())?;
    let text = String::from_utf8_lossy(&output.stdout);
    let value = |name: &str| text.lines().find_map(|line| line.trim().strip_prefix(name)?.trim().parse().ok());
    Ok(value("pixelWidth:").zip(value("pixelHeight:")))
}

/// The long edge that brings the short one down to `short_edge`; None when it's already that small.
/// Working by edges, not width, keeps photos stored sideways (EXIF rotation) right.
fn long_edge_for(width: u32, height: u32, short_edge: u32) -> Option<u32> {
    let short = width.min(height);
    if short_edge == 0 || short <= short_edge {
        return None;
    }
    Some((u64::from(width.max(height)) * u64::from(short_edge)).div_ceil(u64::from(short)) as u32)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn long_edge_keeps_the_aspect_and_never_enlarges() {
        assert_eq!(long_edge_for(3712, 5568, 960), Some(1440));
        assert_eq!(long_edge_for(5568, 3712, 960), Some(1440));
        assert_eq!(long_edge_for(960, 5000, 960), None);
    }

    #[cfg(target_os = "macos")]
    #[tokio::test]
    async fn shrinks_a_real_image_once_and_leaves_small_ones() {
        let cache = std::env::temp_dir().join(format!("thumb-test-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&cache).unwrap();
        let icon = Path::new(env!("CARGO_MANIFEST_DIR")).join("icons/128x128.png");

        let first = thumbnail(&icon, 32, &cache).await.unwrap().unwrap();
        let second = thumbnail(&icon, 32, &cache).await.unwrap().unwrap();
        let size = pixel_size(&first).await.unwrap();
        let too_small = thumbnail(&icon, 128, &cache).await.unwrap();
        let files = std::fs::read_dir(&cache).unwrap().count();
        std::fs::remove_dir_all(&cache).unwrap();

        assert_eq!(size, Some((32, 32)));
        assert_eq!(first, second);
        assert_eq!(files, 1);
        assert_eq!(too_small, None);
    }
}
