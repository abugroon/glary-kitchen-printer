// يمنع ظهور نافذة console في نسخة release على ويندوز
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    glary_printers_lib::run()
}
