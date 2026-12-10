// Files the system asks Colwerk to open. Colwerk is registered for query files (.sql), SQL Server execution plans
// (.sqlplan), DuckDB and SQLite databases and data files (CSV, TSV, Parquet, JSON, NDJSON, Excel), which the page
// queries in a DuckDB scratch connection (bundle.fileAssociations in tauri.conf.json). On Windows
// (tauri.windows.conf.json) only query and database files are associated: the installer would make Colwerk the default
// app for the data files. Files dropped onto a window are handled by the page (webview drag-drop event). The system
// passes them in the arguments (Windows, Linux; those of a second instance arrive through the single-instance plugin)
// or with `RunEvent::Opened` (macOS). They wait in `Opened` until the page takes them with `take_opened_files`: once
// it has loaded, and on the `open-files` event while it runs.

use std::path::PathBuf;
use std::sync::Mutex;

use tauri::{AppHandle, Emitter, Manager};

/// Files the system asked Colwerk to open, until the page takes them (`take_opened_files`).
pub struct Opened(pub Mutex<Vec<PathBuf>>);

/// Extensions of the file associations in tauri.conf.json; other arguments are no files to open.
const OPENED_EXTENSIONS: [&str; 12] = [
    "sql", "sqlplan", "duckdb", "sqlite", "sqlite3", "csv", "tsv", "parquet", "json", "ndjson",
    "jsonl", "xlsx",
];

/// Queues the files among `paths` (absolute) for the page and tells it about them.
pub fn open_files(app: &AppHandle, paths: impl IntoIterator<Item = PathBuf>) {
    let files: Vec<PathBuf> = paths
        .into_iter()
        .filter(|path| {
            path.is_file()
                && path.extension().is_some_and(|ext| {
                    OPENED_EXTENSIONS.contains(&ext.to_string_lossy().to_lowercase().as_str())
                })
        })
        .collect();
    if files.is_empty() {
        return;
    }
    log::info!("opening {} file(s)", files.len());
    app.state::<Opened>().0.lock().unwrap().extend(files);
    let _ = app.emit_to("main", "open-files", ());
}

/// Hands the files queued by `open_files` to the page, each once.
#[tauri::command]
pub fn take_opened_files(opened: tauri::State<Opened>) -> Vec<PathBuf> {
    std::mem::take(&mut *opened.0.lock().unwrap())
}
