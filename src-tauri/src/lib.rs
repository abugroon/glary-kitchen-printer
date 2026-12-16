mod db;
mod i18n;
mod printer;

use i18n::tr;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{Manager, WindowEvent};
use tauri_plugin_log::{RotationStrategy, Target, TargetKind};

/// يُظهر النافذة الرئيسية ويعطيها التركيز.
fn show_main_window(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// يفتح مجلد السجلات في مستكشف الملفات.
#[tauri::command]
fn open_log_dir(app: tauri::AppHandle) -> Result<String, String> {
    let dir = app
        .path()
        .app_log_dir()
        .map_err(|e| format!("{}: {e}", tr("تعذّر تحديد مجلد السجلات", "Could not locate the logs folder")))?;
    std::fs::create_dir_all(&dir).map_err(|e| format!("{}: {e}", tr("تعذّر إنشاء مجلد السجلات", "Could not create the logs folder")))?;
    std::process::Command::new("explorer")
        .arg(&dir)
        .spawn()
        .map_err(|e| format!("{}: {e}", tr("تعذّر فتح المجلد", "Could not open the folder")))?;
    Ok(dir.to_string_lossy().into_owned())
}

/// خروج فعلي من التطبيق (زر الإغلاق يخفي النافذة فقط).
#[tauri::command]
fn quit_app(app: tauri::AppHandle) {
    app.exit(0);
}

fn build_tray(app: &tauri::App) -> tauri::Result<()> {
    let show = MenuItem::with_id(app, "show", i18n::show_label(), true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", i18n::quit_label(), true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show, &quit])?;

    let mut tray = TrayIconBuilder::with_id("main")
        .tooltip("Glary Printers")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "show" => show_main_window(app),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main_window(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    app.manage(i18n::TrayItems { show, quit });
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // يجب أن يُسجَّل أولاً: تشغيل نسخة ثانية يُظهر النافذة الحالية فقط.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_main_window(app);
        }))
        .plugin(
            tauri_plugin_log::Builder::new()
                .targets([
                    Target::new(TargetKind::Stdout),
                    Target::new(TargetKind::LogDir {
                        file_name: Some("glary-printers".into()),
                    }),
                ])
                .max_file_size(2_000_000)
                .rotation_strategy(RotationStrategy::KeepAll)
                .level(log::LevelFilter::Info)
                .build(),
        )
        .plugin(
            tauri_plugin_sql::Builder::default()
                .add_migrations(db::DB_URL, db::migrations())
                .build(),
        )
        .plugin(tauri_plugin_store::Builder::default().build())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec!["--autostart"]),
        ))
        .invoke_handler(tauri::generate_handler![
            printer::print_raw,
            printer::printer_status,
            printer::local_networks,
            printer::scan_printers,
            i18n::set_locale,
            open_log_dir,
            quit_app,
        ])
        .on_window_event(|window, event| {
            // الإغلاق يخفي النافذة فقط؛ الاستقبال والطباعة يستمران في الخلفية.
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .setup(|app| {
            log::info!("Glary Printers v{} started", app.package_info().version);
            build_tray(app)?;
            // عند البدء مع ويندوز (--autostart) تبقى النافذة مخفية في الـ tray.
            let autostarted = std::env::args().any(|a| a == "--autostart");
            if !autostarted {
                show_main_window(app.handle());
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Glary Printers");
}
