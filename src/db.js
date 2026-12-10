import * as SQLite from 'expo-sqlite';

let dbPromise = null;

// Opens (once) the local SQLite database and creates the tables.
export function getDb() {
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = await SQLite.openDatabaseAsync('learnable.db');
      await db.execAsync(`
        CREATE TABLE IF NOT EXISTS users (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          username TEXT NOT NULL UNIQUE COLLATE NOCASE,
          password_hash TEXT NOT NULL,
          role TEXT NOT NULL CHECK (role IN ('admin','staff')),
          full_name_enc TEXT NOT NULL,
          failed_attempts INTEGER NOT NULL DEFAULT 0,
          locked_until INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS audit_log (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          ts INTEGER NOT NULL,
          username TEXT NOT NULL,
          action TEXT NOT NULL,
          details TEXT NOT NULL DEFAULT '',
          severity TEXT NOT NULL DEFAULT 'info',
          acked INTEGER NOT NULL DEFAULT 0,
          prev_hash TEXT NOT NULL,
          entry_hash TEXT NOT NULL
        );
      `);
      return db;
    })();
  }
  return dbPromise;
}
