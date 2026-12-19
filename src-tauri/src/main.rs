// Desktop shell of Colwerk. The app itself is served by the sidecar `colwerk-server` on 127.0.0.1 (server.rs); this
// shell shows the windows (windows.rs), which the page fills with native menus and dialogs through Tauri's JS API
// (app/utils/desktop.ts). Files the system opens with Colwerk: files.rs; log file and diagnostics: logs.rs.
//
// Single instance: launching Colwerk again (tauri-plugin-single-instance) starts no second app and sidecar, but
// brings the existing window to the front.
//
// Updates: tauri-plugin-updater, driven by the page (app/utils/update.ts); automatic updates in the background and
// their installation at the next start: update.rs.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod files;
mod logs;
mod server;
mod update;
mod windows;

use std::collections::HashSet;
use std::path::Path;
use std::sync::Mutex;
use std::sync::atomic::Ordering;
use std::thread;

use tauri::{Manager, RunEvent, WebviewUrl, WindowEvent};
use tauri_plugin_dialog::{DialogExt, MessageDialogKind};
use tauri_plugin_window_state::StateFlags;

use files::{Opened, open_files};
use server::{EXITING, Server, ServerUrl};
use windows::{Shown, focus};

fn main() {
    tauri::Builder::default()
        // Registered first, so a second instance ends before any other plugin starts.
        .plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            focus(app);
            open_files(
                app,
                args.iter().skip(1).map(|arg| Path::new(&cwd).join(arg)),
            );
        }))
        // Without VISIBLE: the window stays hidden until the app has loaded (see windows.rs), not shown on restore.
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(StateFlags::all() - StateFlags::VISIBLE)
                .build(),
        )
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        // Finished queries of background tabs (app/composables/run-notify.ts).
        .plugin(tauri_plugin_notification::init())
        .manage(Server(Mutex::new((None, 0))))
        .manage(Opened(Mutex::new(Vec::new())))
        .manage(ServerUrl(Mutex::new(None)))
        .manage(Shown(Mutex::new(HashSet::new())))
        .invoke_handler(tauri::generate_handler![
            logs::export_diagnostics,
            windows::open_window,
            update::download_update,
            update::discard_update,
            files::take_opened_files
        ])
        .setup(|app| {
            app.handle().plugin(logs::plugin(app.handle()))?;
            log::info!("Colwerk {} started", app.package_info().version);
            // Before the sidecar starts, which the installer replaces; ends the app if it installs.
            #[cfg(windows)]
            update::install_pending(app.handle());
            let cwd = std::env::current_dir().unwrap_or_default();
            open_files(
                app.handle(),
                std::env::args_os().skip(1).map(|arg| cwd.join(arg)),
            );
            app.manage(windows::saved_states(app.handle()));
            windows::ensure_min_size(
                &windows::app_window(app.handle(), "main", WebviewUrl::App("index.html".into()))
                    .build()?,
            );
            let handle = app.handle().clone();
            thread::spawn(move || {
                if let Err(message) = server::supervise(&handle)
                    && !EXITING.load(Ordering::SeqCst)
                {
                    log::error!("{message}");
                    handle
                        .dialog()
                        .message(message)
                        .kind(MessageDialogKind::Error)
                        .title("Colwerk")
                        .blocking_show();
                    handle.exit(1);
                }
            });
            Ok(())
        })
        .on_window_event(|window, event| {
            // On Destroyed, not CloseRequested: the page asks first while transactions are open or exports or imports
            // run (onCloseRequested in app/app.vue); without that listener (page not loaded) the window closes at once.
            if window.label() == "main" && matches!(event, WindowEvent::Destroyed) {
                window.app_handle().exit(0);
            }
        })
        .build(tauri::generate_context!())
        .expect("failed to start Colwerk")
        .run(|app, event| match event {
            RunEvent::Exit => {
                windows::fix_window_state(app);
                server::stop_server(app);
            }
            #[cfg(target_os = "macos")]
            RunEvent::Opened { urls } => {
                focus(app);
                open_files(app, urls.iter().filter_map(|url| url.to_file_path().ok()));
            }
            _ => {}
        });
}
