// The app's windows: creation, allowed navigation, minimum size and the correction of the stored window state.
// Besides `main`, the page opens windows `window-<n>` for tabs moved out of a window (`open_window`). All show the
// same server; closing `main` ends the app.

use std::collections::HashSet;
use std::sync::Mutex;

use tauri::webview::PageLoadEvent;
use tauri::{AppHandle, LogicalSize, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use tauri_plugin_window_state::AppHandleExt;

use crate::logs::redact;
use crate::server::ServerUrl;

/// Labels of the windows that have been shown; the others are still hidden and loading (see `fix_window_state`).
pub struct Shown(pub Mutex<HashSet<String>>);

/// The window states of the previous run, as the window-state plugin stored them (see `fix_window_state`).
pub struct SavedStates(serde_json::Value);

/// Smallest window size in logical pixels; a window that is smaller (or a stored size) gets the default size.
const MIN_SIZE: f64 = 100.0;
const DEFAULT_WIDTH: f64 = 1400.0;
const DEFAULT_HEIGHT: f64 = 900.0;

/// Reads the window states the plugin stored in the previous run, before it overwrites them.
pub fn saved_states(app: &AppHandle) -> SavedStates {
    let saved = app
        .path()
        .app_config_dir()
        .ok()
        .and_then(|dir| std::fs::read(dir.join(app.filename())).ok())
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_else(|| serde_json::json!({}));
    SavedStates(saved)
}

/// Shows the window, unminimized and focused; not while it still waits for the app page (see `app_window`).
pub fn focus(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main")
        && window.url().is_ok_and(|url| url.path() != "/index.html")
    {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// A window of the app. Size and position of the last run are restored by the window-state plugin (a stored size below
/// `MIN_SIZE` is replaced by the default, see `ensure_min_size`), and the window cannot be resized below `MIN_SIZE`.
/// The window is shown once the app page (not the splash) has loaded, in the chosen color mode, so neither the blank
/// native window nor the splash in the system's color mode flashes up before it.
pub fn app_window<'a>(
    app: &'a AppHandle,
    label: &str,
    url: WebviewUrl,
) -> WebviewWindowBuilder<'a, tauri::Wry, AppHandle> {
    let handle = app.clone();
    WebviewWindowBuilder::new(app, label, url)
        .title("Colwerk")
        .on_navigation(move |url| allowed_navigation(&handle, url))
        .inner_size(DEFAULT_WIDTH, DEFAULT_HEIGHT)
        .min_inner_size(MIN_SIZE, MIN_SIZE)
        .visible(false)
        .on_page_load(|window, payload| {
            if payload.event() == PageLoadEvent::Finished && payload.url().path() != "/index.html" {
                let _ = window.show();
                if let Ok(mut shown) = window.state::<Shown>().0.lock() {
                    shown.insert(window.label().to_string());
                }
            }
        })
}

/// The windows only show the splash (Tauri's own origin) and the current server: the commands of the page are allowed
/// for any port on 127.0.0.1 (capabilities/default.json, the port is only known at runtime), so a window must not be
/// navigated to another program listening there.
fn allowed_navigation(app: &AppHandle, url: &tauri::Url) -> bool {
    if url.scheme() == "tauri" || url.host_str() == Some("tauri.localhost") {
        return true;
    }
    let server = app.state::<ServerUrl>().0.lock().unwrap().clone();
    let allowed = server
        .and_then(|server| server.parse::<tauri::Url>().ok())
        .is_some_and(|server| server.origin() == url.origin());
    if !allowed {
        log::warn!("blocked navigation to {}", redact(url.as_str()));
    }
    allowed
}

/// Gives a window that was restored too small (a size stored by an earlier version) the default size.
pub fn ensure_min_size(window: &WebviewWindow) {
    let too_small = window
        .scale_factor()
        .and_then(|scale| Ok(window.inner_size()?.to_logical::<f64>(scale)))
        .is_ok_and(|size| size.width < MIN_SIZE || size.height < MIN_SIZE);
    if too_small {
        let _ = window.set_size(LogicalSize::new(DEFAULT_WIDTH, DEFAULT_HEIGHT));
    }
}

/// The window-state plugin tracks a window from its creation, while it is still hidden and loading, and may store a
/// tiny size for it when the app exits then. The plugin saves first on `RunEvent::Exit` (plugins are notified before
/// the app's callback), so this corrects the file afterwards: windows that were never shown get their previous state
/// back, and sizes below `MIN_SIZE` are dropped, which means the default size at the next start.
pub fn fix_window_state(app: &AppHandle) {
    let path = match app.path().app_config_dir() {
        Ok(dir) => dir.join(app.filename()),
        Err(e) => return log::warn!("window state: {e}"),
    };
    let Ok(bytes) = std::fs::read(&path) else {
        return;
    };
    let Ok(written) = serde_json::from_slice(&bytes) else {
        return;
    };
    let scale = app
        .get_webview_window("main")
        .and_then(|window| window.scale_factor().ok())
        .unwrap_or(1.0);
    let shown = app.state::<Shown>().0.lock().unwrap().clone();
    let saved = &app.state::<SavedStates>().0;
    if let Some(fixed) = corrected_states(&written, saved, &shown, MIN_SIZE * scale)
        && let Err(e) = serde_json::to_vec_pretty(&fixed)
            .map_err(|e| e.to_string())
            .and_then(|bytes| std::fs::write(&path, bytes).map_err(|e| e.to_string()))
    {
        log::warn!("window state: {e}");
    }
}

/// `written` without the entries of windows not in `shown` (replaced by their entry in `saved`, if any) and without
/// sizes below `min` physical pixels; `None` if that changes nothing.
fn corrected_states(
    written: &serde_json::Value,
    saved: &serde_json::Value,
    shown: &HashSet<String>,
    min: f64,
) -> Option<serde_json::Value> {
    let mut fixed = written.as_object()?.clone();
    for label in written.as_object()?.keys().filter(|l| !shown.contains(*l)) {
        match saved.get(label) {
            Some(state) => fixed.insert(label.clone(), state.clone()),
            None => fixed.remove(label),
        };
    }
    fixed.retain(|_, state| {
        ["width", "height"].iter().all(|key| {
            state
                .get(key)
                .and_then(|v| v.as_f64())
                .is_none_or(|v| v >= min)
        })
    });
    let fixed = serde_json::Value::Object(fixed);
    (fixed != *written).then_some(fixed)
}

/// Opens the window `label` (`window-<n>`) on the server, unless it is open already. Async: creating a window in a
/// synchronous command deadlocks on Windows.
#[tauri::command]
pub async fn open_window(app: AppHandle, label: String) -> Result<(), String> {
    if app.get_webview_window(&label).is_some() {
        return Ok(());
    }
    let url = app.state::<ServerUrl>().0.lock().unwrap().clone();
    let url = url.ok_or("the server has not started yet")?;
    let url = url.parse().map_err(|e| format!("{e}"))?;
    let window = app_window(&app, &label, WebviewUrl::External(url))
        .build()
        .map_err(|e| e.to_string())?;
    ensure_min_size(&window);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn shown(labels: &[&str]) -> HashSet<String> {
        labels.iter().map(|l| l.to_string()).collect()
    }

    #[test]
    fn reverts_window_that_was_not_shown() {
        let written = json!({"main": {"width": 2, "height": 2}});
        let saved = json!({"main": {"width": 1400, "height": 900}});
        let fixed = corrected_states(&written, &saved, &shown(&[]), 100.0);
        assert_eq!(fixed, Some(saved));
    }

    #[test]
    fn removes_window_that_was_not_shown_without_saved_state() {
        let written = json!({"window-1": {"width": 800, "height": 600}});
        let fixed = corrected_states(&written, &json!({}), &shown(&[]), 100.0);
        assert_eq!(fixed, Some(json!({})));
    }

    #[test]
    fn removes_size_below_minimum() {
        let written = json!({"main": {"width": 2, "height": 2}});
        let fixed = corrected_states(&written, &json!({}), &shown(&["main"]), 100.0);
        assert_eq!(fixed, Some(json!({})));
    }

    #[test]
    fn keeps_valid_shown_window() {
        let written = json!({"main": {"width": 1400, "height": 900}});
        let saved = json!({"main": {"width": 800, "height": 600}});
        assert_eq!(
            corrected_states(&written, &saved, &shown(&["main"]), 100.0),
            None
        );
    }
}
