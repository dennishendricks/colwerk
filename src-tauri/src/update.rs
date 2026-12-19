// Automatic updates (setting `updates.automatic`, app/utils/update.ts): the page checks for a newer version with
// tauri-plugin-updater and hands it to `download_update`, which downloads it in the background.
//
// Windows: the package and its manifest entry are kept in `<app data>/update/` and installed at the next start,
// before the sidecar starts (`install_pending`): no colwerk-server.exe of the app runs then, and the installer starts
// Colwerk again. The signature is checked again there, since the directory is writable by the user.
//
// macOS: the bundle can be replaced while the app runs, so the update is installed right after the download; the new
// version runs from the next start. Only where the user may write the bundle, since the plugin would otherwise ask
// for an administrator password unasked; the page then offers the installation on demand instead.

use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;
use std::sync::atomic::AtomicBool;

use tauri::{AppHandle, Manager, ResourceId, Webview};
use tauri_plugin_updater::Update;

/// Version downloaded (Windows) or installed (macOS) in this run, ready for the next start.
static READY: Mutex<Option<String>> = Mutex::new(None);

/// Set once the bundle was replaced (macOS): a sidecar that ends is not restarted from the new bundle (server.rs).
pub static INSTALLED: AtomicBool = AtomicBool::new(false);

/// Downloads the update `rid` of the page's check (signature checked) for the next start. Resolves with false where
/// it must be installed on demand (macOS without write access to the bundle); a version that is ready already is not
/// downloaded again.
#[tauri::command]
pub async fn download_update(webview: Webview, rid: ResourceId) -> Result<bool, String> {
    let update = webview
        .resources_table()
        .get::<Update>(rid)
        .map_err(|e| e.to_string())?;
    if READY.lock().unwrap().as_ref() == Some(&update.version) {
        return Ok(true);
    }
    if !can_install()? {
        log::info!(
            "update {}: no write access to the app, installed on demand",
            update.version
        );
        return Ok(false);
    }
    log::info!("downloading update {}", update.version);
    let bytes = update
        .download(|_, _| {}, || {})
        .await
        .map_err(|e| e.to_string())?;
    prepare(webview.app_handle(), &update, &bytes)?;
    log::info!("update {} ready for the next start", update.version);
    *READY.lock().unwrap() = Some(update.version.clone());
    Ok(true)
}

/// Deletes a download that waits for the next start (automatic updates turned off).
#[tauri::command]
pub fn discard_update(app: AppHandle) {
    if let Ok(dir) = update_dir(&app)
        && fs::remove_dir_all(&dir).is_ok()
    {
        log::info!("downloaded update discarded");
        *READY.lock().unwrap() = None;
    }
}

fn update_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map(|dir| dir.join("update"))
        .map_err(|e| e.to_string())
}

/// Whether the user may replace the bundle and the directory it is in (rename of the bundle).
#[cfg(target_os = "macos")]
fn can_install() -> Result<bool, String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let bundle =
        tauri_plugin_updater::extract_path_from_executable(&exe).map_err(|e| e.to_string())?;
    let writable = |dir: &std::path::Path| {
        let probe = dir.join(".colwerk-update-probe");
        let created = fs::File::create(&probe).is_ok();
        let _ = fs::remove_file(&probe);
        created
    };
    Ok(writable(&bundle) && bundle.parent().is_some_and(writable))
}

#[cfg(not(target_os = "macos"))]
fn can_install() -> Result<bool, String> {
    Ok(true)
}

/// Replaces the bundle; the running app keeps its code, the new version starts with the next start.
#[cfg(target_os = "macos")]
fn prepare(_app: &AppHandle, update: &Update, bytes: &[u8]) -> Result<(), String> {
    update.install(bytes).map_err(|e| e.to_string())?;
    INSTALLED.store(true, std::sync::atomic::Ordering::SeqCst);
    Ok(())
}

/// Keeps package and manifest entry for `install_pending`. Written to a temporary directory that is renamed at the
/// end, so an interrupted download leaves nothing that would be installed.
#[cfg(windows)]
fn prepare(app: &AppHandle, update: &Update, bytes: &[u8]) -> Result<(), String> {
    let dir = update_dir(app)?;
    let temp = dir.with_extension("tmp");
    let keep = || -> std::io::Result<()> {
        let _ = fs::remove_dir_all(&temp);
        fs::create_dir_all(&temp)?;
        fs::write(temp.join("package"), bytes)?;
        fs::write(temp.join("update.json"), update.raw_json.to_string())?;
        let _ = fs::remove_dir_all(&dir);
        fs::rename(&temp, &dir)
    };
    keep().map_err(|e| format!("{}: {e}", dir.display()))
}

/// Linux: the .deb has no auto update (the page does not offer it there).
#[cfg(not(any(target_os = "macos", windows)))]
fn prepare(_app: &AppHandle, _update: &Update, _bytes: &[u8]) -> Result<(), String> {
    Err("automatic updates are not supported on this system".into())
}

/// Installs a downloaded update at the start, before the sidecar starts. The installer ends the app and starts the new
/// version; a download that is not newer than the running version (e.g. installed by hand meanwhile) is deleted. The
/// download is deleted before the installer starts, so a failed or cancelled installation is not tried at every start.
#[cfg(windows)]
pub fn install_pending(app: &AppHandle) {
    use tauri_plugin_updater::UpdaterExt;

    let Ok(dir) = update_dir(app) else {
        return;
    };
    let _ = fs::remove_dir_all(dir.with_extension("tmp"));
    let Ok(manifest) = fs::read(dir.join("update.json")) else {
        return;
    };
    let package = fs::read(dir.join("package"));
    let _ = fs::remove_dir_all(&dir);
    let install = || -> Result<(), String> {
        let package = package.map_err(|e| e.to_string())?;
        let manifest = serde_json::from_slice(&manifest).map_err(|e| e.to_string())?;
        // The plugin's own check: version newer than the running one, signature binding package and version.
        let Some(update) = app
            .updater()
            .and_then(|updater| updater.restore_update(manifest))
            .map_err(|e| e.to_string())?
        else {
            log::info!("downloaded update is not newer than the running version, deleted");
            return Ok(());
        };
        log::info!("installing update {}", update.version);
        // Ends the app once the installer runs (passive mode with /UPDATE and /R, as a manual installation).
        update.install(package).map_err(|e| e.to_string())
    };
    if let Err(e) = install() {
        log::error!("installing the downloaded update failed: {e}");
    }
}
