// The sidecar `colwerk-server` (launcher/main.ts, a Bun single-file executable next to this binary): start,
// supervision and stop.
//
// Startup: the sidecar starts first, then the window opens with a blank page (splash/), so both start up at the
// same time. Once it listens, the sidecar prints `Colwerk: <url>` with the session token in the fragment, and the
// windows navigate there.
//
// Supervision: a health check requests the server's page regularly; a sidecar that stops answering is killed. A
// sidecar that ends while the app runs is restarted (a few times within a while), and the windows navigate to its
// new URL; beyond that limit `supervise` returns the error to show.
//
// Updates: on Windows the installer replaces `colwerk-server.exe`, which must not be running then: the page stops it
// with `pause_server` before installing, and `resume_server` starts it again if the installation fails.

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::process::{Child, ChildStdout, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Condvar, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use tauri::{AppHandle, Manager};

use crate::logs::{log_dir, log_lines, redact};

/// The running sidecar with the number of its start (see `watch_health`); the child is taken on exit.
pub struct Server(pub Mutex<(Option<Child>, u32)>);

/// URL of the running server (with the session token), which every window shows.
pub struct ServerUrl(pub Mutex<Option<String>>);

/// Set once the app exits, when the sidecar ending is expected.
pub static EXITING: AtomicBool = AtomicBool::new(false);

/// Set while an update is installed (`pause_server`): the stopped sidecar is not restarted until `resume_server`.
static PAUSED: Mutex<bool> = Mutex::new(false);
static RESUMED: Condvar = Condvar::new();

/// Exit code of a sidecar refused because another Colwerk uses the data directory (launcher/common.ts).
const ALREADY_RUNNING: i32 = 3;

/// Restarts since the app started.
pub static RESTARTS: AtomicU32 = AtomicU32::new(0);

/// More restarts than this within `RESTART_WINDOW` end the app.
const MAX_RESTARTS: usize = 3;
const RESTART_WINDOW: Duration = Duration::from_secs(300);

/// A sidecar that has not answered for `HEALTH_FAILURES` checks in a row (about two minutes) is considered hung.
/// Lenient, since a busy event loop (e.g. a large export) may delay the answer for a while.
const HEALTH_INTERVAL: Duration = Duration::from_secs(20);
const HEALTH_TIMEOUT: Duration = Duration::from_secs(10);
const HEALTH_FAILURES: u32 = 4;

/// Starts the sidecar; resolves with its stdout, or `None` in development (`bun run dev --desktop`), where the
/// Nuxt dev server at COLWERK_URL takes its place.
fn start_server(app: &AppHandle) -> Result<Option<ChildStdout>, String> {
    #[cfg(debug_assertions)]
    if std::env::var_os("COLWERK_URL").is_some() {
        return Ok(None);
    }
    let exe = std::env::current_exe()
        .map_err(|e| e.to_string())?
        .with_file_name(format!("colwerk-server{}", std::env::consts::EXE_SUFFIX));
    let mut command = Command::new(&exe);
    // The sidecar ends when its stdin closes, so it does not outlive the app even if the app crashes.
    command
        .env("COLWERK_DESKTOP", "1")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    let mut child = command
        .spawn()
        .map_err(|e| format!("{}: {e}", exe.display()))?;
    let stdout = child.stdout.take();
    if let Some(stderr) = child.stderr.take() {
        thread::spawn(move || log_lines(stderr, log::Level::Warn));
    }
    log::info!("server started (pid {})", child.id());
    let state = app.state::<Server>();
    let mut server = state.0.lock().unwrap();
    *server = (Some(child), server.1 + 1);
    Ok(stdout)
}

/// Starts the sidecar and shows it in the window; restarts it when it ends while the app runs. Returns when the app
/// exits, or with the message to show when the sidecar cannot be started or keeps ending.
pub fn supervise(app: &AppHandle) -> Result<(), String> {
    let mut restarts: Vec<Instant> = Vec::new();
    loop {
        let Some(stdout) = start_server(app)? else {
            return navigate(app, &std::env::var("COLWERK_URL").unwrap_or_default());
        };
        show_server(app, stdout)?;
        let child = app.state::<Server>().0.lock().unwrap().0.take();
        if let Some(mut child) = child {
            match child.wait() {
                Ok(status) if status.code() == Some(ALREADY_RUNNING) => {
                    return Err(format!(
                        "Colwerk is already running with the same data directory, e.g. as colwerk-server in a \
                         terminal. Quit it and start Colwerk again.\n\nDetails are in the log: {}",
                        log_dir(app).display()
                    ));
                }
                Ok(status) => log::warn!("server ended: {status}"),
                Err(e) => log::warn!("server ended: {e}"),
            }
        }
        if EXITING.load(Ordering::SeqCst) {
            return Ok(());
        }
        {
            let mut paused = PAUSED.lock().unwrap();
            if *paused {
                while *paused && !EXITING.load(Ordering::SeqCst) {
                    paused = RESUMED.wait(paused).unwrap();
                }
                if EXITING.load(Ordering::SeqCst) {
                    return Ok(());
                }
                continue;
            }
        }
        restarts.retain(|t| t.elapsed() < RESTART_WINDOW);
        if restarts.len() >= MAX_RESTARTS {
            return Err(format!(
                "The Colwerk server stopped unexpectedly.\n\nDetails are in the log: {}",
                log_dir(app).display()
            ));
        }
        restarts.push(Instant::now());
        RESTARTS.fetch_add(1, Ordering::SeqCst);
        log::warn!("restarting server ({}/{MAX_RESTARTS})", restarts.len());
    }
}

/// Shows the server at `url` in every window, and in the windows opened later.
fn navigate(app: &AppHandle, url: &str) -> Result<(), String> {
    let parsed: tauri::Url = url.parse().map_err(|e| format!("{url}: {e}"))?;
    *app.state::<ServerUrl>().0.lock().unwrap() = Some(url.to_string());
    for window in app.webview_windows().values() {
        window.navigate(parsed.clone()).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Navigates the windows to the server once it listens and starts its health check; returns when the sidecar's
/// stdout closes (it ended or was killed).
fn show_server(app: &AppHandle, stdout: ChildStdout) -> Result<(), String> {
    let start = app.state::<Server>().0.lock().unwrap().1;
    // Everything else the sidecar prints goes to the log.
    for line in BufReader::new(stdout).lines().map_while(Result::ok) {
        log::info!("server: {}", redact(&line));
        if let Some(url) = line.trim().strip_prefix("Colwerk: ") {
            navigate(app, url)?;
            if let Some(port) = url.parse::<tauri::Url>().ok().and_then(|u| u.port()) {
                let app = app.clone();
                thread::spawn(move || watch_health(&app, port, start));
            }
        }
    }
    Ok(())
}

/// Checks the sidecar of the given start regularly and kills it once it has stopped answering; ends with it.
fn watch_health(app: &AppHandle, port: u16, start: u32) {
    let state = app.state::<Server>();
    let mut failures = 0;
    loop {
        thread::sleep(HEALTH_INTERVAL);
        let current = || {
            let server = state.0.lock().unwrap();
            server.1 == start && server.0.is_some()
        };
        if EXITING.load(Ordering::SeqCst) || !current() {
            return;
        }
        if responds(port) {
            failures = 0;
            continue;
        }
        failures += 1;
        log::warn!("server did not answer the health check ({failures}/{HEALTH_FAILURES})");
        if failures >= HEALTH_FAILURES {
            let mut server = state.0.lock().unwrap();
            if server.1 == start
                && let Some(child) = server.0.as_mut()
            {
                log::error!("server hangs, ending it");
                let _ = child.kill();
            }
            return;
        }
    }
}

/// Any HTTP answer counts: the page itself needs the token, but an answer shows that the server works.
fn responds(port: u16) -> bool {
    let probe = || -> std::io::Result<bool> {
        let mut stream =
            TcpStream::connect_timeout(&SocketAddr::from(([127, 0, 0, 1], port)), HEALTH_TIMEOUT)?;
        stream.set_read_timeout(Some(HEALTH_TIMEOUT))?;
        stream.set_write_timeout(Some(HEALTH_TIMEOUT))?;
        write!(
            stream,
            "GET / HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n\r\n"
        )?;
        let mut head = [0; 5];
        stream.read_exact(&mut head)?;
        Ok(&head == b"HTTP/")
    };
    probe().unwrap_or(false)
}

/// Ends the sidecar as the app exits.
pub fn stop_server(app: &AppHandle) {
    EXITING.store(true, Ordering::SeqCst);
    RESUMED.notify_all();
    end_server(app);
}

/// Stops the sidecar for the update installer (Windows), without restarting it.
#[tauri::command]
pub fn pause_server(app: AppHandle) {
    log::info!("stopping server for the update");
    *PAUSED.lock().unwrap() = true;
    end_server(&app);
}

/// Starts the sidecar again after a failed update; the window navigates to it.
#[tauri::command]
pub fn resume_server(error: String) {
    log::warn!("update failed, restarting server: {error}");
    *PAUSED.lock().unwrap() = false;
    RESUMED.notify_all();
}

/// Closes the sidecar's stdin, so it ends on its own: it cancels running statements, closes its sessions (within 3 s,
/// launcher/common.ts) and removes its instance file. Killed if that takes longer than 4 s.
fn end_server(app: &AppHandle) {
    let Some(mut child) = app.state::<Server>().0.lock().unwrap().0.take() else {
        return;
    };
    drop(child.stdin.take());
    for _ in 0..80 {
        if let Ok(Some(_)) = child.try_wait() {
            return;
        }
        thread::sleep(Duration::from_millis(50));
    }
    let _ = child.kill();
    let _ = child.wait();
}
