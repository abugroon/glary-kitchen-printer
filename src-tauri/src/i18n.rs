//! لغة الرسائل القادمة من Rust وقائمة الأيقونة. الواجهة تضبطها عند البدء وعند تغيير اللغة.

use std::sync::atomic::{AtomicBool, Ordering};
use tauri::menu::MenuItem;
use tauri::{Manager, Wry};

static ENGLISH: AtomicBool = AtomicBool::new(false);

pub fn tr(ar: &'static str, en: &'static str) -> &'static str {
    if ENGLISH.load(Ordering::Relaxed) {
        en
    } else {
        ar
    }
}

pub struct TrayItems {
    pub show: MenuItem<Wry>,
    pub quit: MenuItem<Wry>,
}

pub fn show_label() -> &'static str {
    tr("إظهار النافذة", "Show window")
}

pub fn quit_label() -> &'static str {
    tr("خروج", "Quit")
}

#[tauri::command]
pub fn set_locale(app: tauri::AppHandle, locale: String) -> Result<(), String> {
    ENGLISH.store(locale == "en", Ordering::Relaxed);
    if let Some(items) = app.try_state::<TrayItems>() {
        items.show.set_text(show_label()).map_err(|e| e.to_string())?;
        items.quit.set_text(quit_label()).map_err(|e| e.to_string())?;
    }
    Ok(())
}
