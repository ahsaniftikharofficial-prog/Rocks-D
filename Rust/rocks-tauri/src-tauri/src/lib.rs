use tauri::Manager;

#[tauri::command]
fn minimize(window: tauri::Window) {
    let _ = window.minimize();
}

#[tauri::command]
fn maximize(window: tauri::Window) {
    if window.is_maximized().unwrap_or(false) {
        let _ = window.unmaximize();
    } else {
        let _ = window.maximize();
    }
}

#[tauri::command]
fn close_window(window: tauri::Window) {
    let _ = window.close();
}

#[tauri::command]
fn is_maximized(window: tauri::Window) -> bool {
    window.is_maximized().unwrap_or(false)
}

pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let win = app.get_webview_window("main").unwrap();
            let win2 = win.clone();
            win.on_window_event(move |e| {
                if let tauri::WindowEvent::Resized(_) = e {
                    let _ = win2.emit(
                        "window-maximized",
                        win2.is_maximized().unwrap_or(false)
                    );
                }
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            minimize, maximize, close_window, is_maximized
        ])
        .run(tauri::generate_context!())
        .expect("Rocks D. Downloader error");
}
