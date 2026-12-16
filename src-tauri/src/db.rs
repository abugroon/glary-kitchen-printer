//! مخطط SQLite (يُطبَّق عبر tauri-plugin-sql عند أول Database.load).

use tauri_plugin_sql::{Migration, MigrationKind};

pub const DB_URL: &str = "sqlite:glary.db";

pub fn migrations() -> Vec<Migration> {
    vec![Migration {
        version: 1,
        description: "initial schema",
        kind: MigrationKind::Up,
        sql: r#"
CREATE TABLE printers (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    name                TEXT    NOT NULL,
    ip                  TEXT    NOT NULL UNIQUE,
    port                INTEGER NOT NULL DEFAULT 9100,
    paper_width         INTEGER NOT NULL DEFAULT 80,
    use_for_all         INTEGER NOT NULL DEFAULT 0,
    beep                INTEGER NOT NULL DEFAULT 1,
    enabled             INTEGER NOT NULL DEFAULT 1,
    fallback_printer_id INTEGER,
    created_at          TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE categories (
    id   INTEGER PRIMARY KEY,
    name TEXT NOT NULL
);

-- بلا مفتاح أجنبي على categories: الفئات تُستبدل عند كل مزامنة والربط يجب أن يبقى.
CREATE TABLE printer_categories (
    printer_id  INTEGER NOT NULL,
    category_id INTEGER NOT NULL,
    PRIMARY KEY (printer_id, category_id)
);

CREATE TABLE invoices (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    dedup_key     TEXT    NOT NULL UNIQUE,
    type          TEXT    NOT NULL,
    order_id      TEXT,
    invoice_no    TEXT,
    customer_name TEXT,
    total         TEXT,
    invoice_date  TEXT,
    payload       TEXT    NOT NULL,
    jobs_created  INTEGER NOT NULL DEFAULT 0,
    received_at   TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- وحدة الطباعة = (فاتورة × نوع × فئة × طابعة). kind='category' الآن، و'invoice' للفاتورة الكاملة لاحقاً.
CREATE TABLE print_jobs (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    invoice_id      INTEGER NOT NULL,
    kind            TEXT    NOT NULL DEFAULT 'category',
    cat_id          TEXT    NOT NULL,
    printer_id      INTEGER NOT NULL,
    status          TEXT    NOT NULL DEFAULT 'pending',
    attempts        INTEGER NOT NULL DEFAULT 0,
    last_error      TEXT,
    next_attempt_at INTEGER NOT NULL DEFAULT 0,
    used_fallback   INTEGER NOT NULL DEFAULT 0,
    printed_at      TEXT,
    created_at      TEXT    NOT NULL DEFAULT (datetime('now')),
    updated_at      TEXT    NOT NULL DEFAULT (datetime('now')),
    UNIQUE (invoice_id, kind, cat_id, printer_id)
);

CREATE INDEX idx_jobs_queue   ON print_jobs (printer_id, status, id);
CREATE INDEX idx_jobs_invoice ON print_jobs (invoice_id);
"#,
    },
    Migration {
        version: 2,
        description: "held late invoices",
        kind: MigrationKind::Up,
        // held = 1: وصل متأخراً ولم يُطبع تلقائياً؛ ينتظر ضغط «طباعة» من السجل.
        sql: "ALTER TABLE invoices ADD COLUMN held INTEGER NOT NULL DEFAULT 0;",
    }]
}
