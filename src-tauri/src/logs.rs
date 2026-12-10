// Logging and diagnostics. Everything the sidecar prints (stdout and stderr) and the shell's own events go to a
// rotating log file in `logs/` of the data directory (core/data-dir.ts), without the session token.
// `export_diagnostics` (Help menu) writes the app version, system, sidecar state and log files to one text file, for
// bug reports.

use std::fmt::Write as _;
use std::io::{BufRead, BufReader, Read};
use std::path::PathBuf;
use std::sync::atomic::Ordering;

use tauri::{AppHandle, Manager, WebviewWindow};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_log::{RotationStrategy, Target, TargetKind};

use crate::server::{RESTARTS, Server};

/// The log plugin: stdout and rotating files in `logs/` of the data directory.
pub fn plugin(app: &AppHandle) -> tauri::plugin::TauriPlugin<tauri::Wry> {
    tauri_plugin_log::Builder::new()
        .clear_targets()
        .target(Target::new(TargetKind::Stdout))
        .target(Target::new(TargetKind::Folder {
            path: log_dir(app),
            file_name: Some("colwerk".into()),
        }))
        .level(log::LevelFilter::Info)
        .max_file_size(5_000_000)
        .rotation_strategy(RotationStrategy::KeepSome(3))
        .build()
}

/// The data directory of core/data-dir.ts: `COLWERK_DATA_DIR`, otherwise `colwerk` in the platform's config
/// directory (`~/Library/Application Support`, `%APPDATA%`, `$XDG_CONFIG_HOME` or `~/.config`).
fn data_dir(app: &AppHandle) -> PathBuf {
    std::env::var_os("COLWERK_DATA_DIR")
        .map(PathBuf::from)
        .or_else(|| app.path().config_dir().ok().map(|dir| dir.join("colwerk")))
        .unwrap_or_else(|| PathBuf::from("colwerk"))
}

pub fn log_dir(app: &AppHandle) -> PathBuf {
    data_dir(app).join("logs")
}

/// Logs each line of the sidecar's `stream` (stderr) until it closes.
pub fn log_lines(stream: impl Read, level: log::Level) {
    for line in BufReader::new(stream).lines().map_while(Result::ok) {
        log::log!(level, "server: {}", redact(&line));
    }
}

/// The session token travels in the URL fragment (`#token=…`) and must not end up in the log.
pub fn redact(line: &str) -> String {
    match line.find("#token=") {
        Some(at) => format!("{}#token=<redacted>", &line[..at]),
        None => line.to_string(),
    }
}

/// Asks where to save (a dialog with `title`) and writes version, system, sidecar state and the log files (oldest first)
/// there; resolves with the path, `None` if cancelled. The path comes from the dialog, never from the page. The logs
/// hold no session token, but may hold SQL and error messages of the server. Async: a blocking dialog in a synchronous
/// command would block the main thread.
#[tauri::command]
pub async fn export_diagnostics(
    app: AppHandle,
    window: WebviewWindow,
    title: String,
) -> Result<Option<PathBuf>, String> {
    let Some(path) = app
        .dialog()
        .file()
        .set_parent(&window)
        .set_title(title)
        .set_file_name("colwerk-diagnostics.txt")
        .blocking_save_file()
    else {
        return Ok(None);
    };
    let path = path.into_path().map_err(|e| e.to_string())?;
    let running = {
        let state = app.state::<Server>();
        let mut server = state.0.lock().unwrap();
        server
            .0
            .as_mut()
            .is_some_and(|child| matches!(child.try_wait(), Ok(None)))
    };
    let mut out = String::new();
    let _ = writeln!(out, "Colwerk {}", app.package_info().version);
    let _ = writeln!(
        out,
        "System: {} {}",
        std::env::consts::OS,
        std::env::consts::ARCH
    );
    let _ = writeln!(out, "Data directory: {}", data_dir(&app).display());
    let _ = writeln!(
        out,
        "Server: {}, restarts: {}",
        if running { "running" } else { "not running" },
        RESTARTS.load(Ordering::SeqCst)
    );
    let mut logs: Vec<PathBuf> = std::fs::read_dir(log_dir(&app))
        .map(|dir| dir.filter_map(Result::ok).map(|e| e.path()).collect())
        .unwrap_or_default();
    logs.sort_by_key(|p| std::fs::metadata(p).and_then(|m| m.modified()).ok());
    for log in logs {
        let text = std::fs::read(&log).map_err(|e| format!("{}: {e}", log.display()))?;
        let name = log.file_name().unwrap_or_default().to_string_lossy();
        let _ = write!(
            out,
            "\n===== {name} =====\n{}",
            String::from_utf8_lossy(&text)
        );
    }
    std::fs::write(&path, out).map_err(|e| format!("{}: {e}", path.display()))?;
    Ok(Some(path))
}
