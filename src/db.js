import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/**
 * Creates and initializes an Ultron SQLite database instance.
 * Supports ':memory:' for tests or a file path on disk.
 */
export function createDatabase(dbPath = path.resolve(process.cwd(), 'data', 'ultron.db')) {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS memories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category TEXT NOT NULL DEFAULT 'general',
      content TEXT NOT NULL,
      importance INTEGER NOT NULL DEFAULT 3,
      memory_type TEXT NOT NULL DEFAULT 'semantic',
      source TEXT NOT NULL DEFAULT 'user',
      confidence REAL NOT NULL DEFAULT 0.85,
      superseded_by INTEGER DEFAULT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS conversation_summaries (
      session_id TEXT PRIMARY KEY,
      summary TEXT NOT NULL,
      up_to_message_id INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id TEXT NOT NULL DEFAULT 'default',
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      tool_calls_json TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS calendar_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      description TEXT DEFAULT '',
      start_time TEXT NOT NULL,
      end_time TEXT DEFAULT '',
      location TEXT DEFAULT '',
      external_id TEXT DEFAULT '',
      source TEXT NOT NULL DEFAULT 'local',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS contacts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL COLLATE NOCASE,
      phone TEXT NOT NULL,
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS call_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      contact_name TEXT DEFAULT '',
      phone TEXT NOT NULL,
      message TEXT DEFAULT '',
      provider TEXT NOT NULL,
      status TEXT NOT NULL,
      external_sid TEXT DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS leads (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      business TEXT DEFAULT '',
      contact TEXT DEFAULT '',
      channel TEXT DEFAULT 'cold-outreach',
      offer TEXT DEFAULT 'AI Voice Receptionist',
      status TEXT NOT NULL DEFAULT 'new',
      value_usd INTEGER NOT NULL DEFAULT 500,
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS autopilot_jobs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category TEXT NOT NULL DEFAULT 'all',
      region_code TEXT NOT NULL DEFAULT 'IN',
      format TEXT NOT NULL DEFAULT 'shorts',
      title TEXT NOT NULL,
      thumbnail_text TEXT DEFAULT '',
      description TEXT DEFAULT '',
      tags_json TEXT DEFAULT '[]',
      script_json TEXT DEFAULT '{}',
      voice_provider TEXT DEFAULT '',
      video_path TEXT DEFAULT '',
      thumbnail_path TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'draft',
      privacy_status TEXT NOT NULL DEFAULT 'private',
      youtube_video_id TEXT DEFAULT '',
      youtube_url TEXT DEFAULT '',
      error_message TEXT DEFAULT '',
      language TEXT NOT NULL DEFAULT 'hi',
      channel_id INTEGER DEFAULT 1,
      visual_style TEXT NOT NULL DEFAULT 'cyber',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS channels (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'all',
      language TEXT NOT NULL DEFAULT 'hi',
      voice_gender TEXT NOT NULL DEFAULT 'male',
      format TEXT NOT NULL DEFAULT 'shorts',
      visual_style TEXT NOT NULL DEFAULT 'cyber',
      region_code TEXT NOT NULL DEFAULT 'IN',
      youtube_refresh_token TEXT DEFAULT '',
      created_at TEXT NOT NULL
    );
  `);

  // Safe migrations for existing databases
  for (const sql of [
    `ALTER TABLE autopilot_jobs ADD COLUMN language TEXT NOT NULL DEFAULT 'hi';`,
    `ALTER TABLE autopilot_jobs ADD COLUMN channel_id INTEGER DEFAULT 1;`,
    `ALTER TABLE autopilot_jobs ADD COLUMN visual_style TEXT NOT NULL DEFAULT 'cyber';`,
    `ALTER TABLE autopilot_jobs ADD COLUMN logs_json TEXT DEFAULT '[]';`,
    `ALTER TABLE autopilot_jobs ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0;`,
    `ALTER TABLE autopilot_jobs ADD COLUMN updated_at TEXT DEFAULT '';`,
    `ALTER TABLE memories ADD COLUMN memory_type TEXT NOT NULL DEFAULT 'semantic';`,
    `ALTER TABLE memories ADD COLUMN source TEXT NOT NULL DEFAULT 'user';`,
    `ALTER TABLE memories ADD COLUMN confidence REAL NOT NULL DEFAULT 0.85;`,
    `ALTER TABLE memories ADD COLUMN superseded_by INTEGER DEFAULT NULL;`,
  ]) {
    try {
      db.exec(sql);
    } catch {
      // Column already exists
    }
  }

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_memories_cat_imp ON memories(category, importance DESC, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_memories_active ON memories(superseded_by, memory_type, importance DESC);
    CREATE INDEX IF NOT EXISTS idx_messages_session_id ON messages(session_id, id DESC);
    CREATE INDEX IF NOT EXISTS idx_calendar_start ON calendar_events(start_time ASC);
    CREATE INDEX IF NOT EXISTS idx_autopilot_jobs_status_chan ON autopilot_jobs(status, channel_id, id DESC);

    CREATE VIRTUAL TABLE IF NOT EXISTS memories_fts USING fts5(
      content,
      category,
      content='memories',
      content_rowid='id'
    );

    CREATE TRIGGER IF NOT EXISTS memories_ai AFTER INSERT ON memories BEGIN
      INSERT INTO memories_fts(rowid, content, category) VALUES (new.id, new.content, new.category);
    END;
    CREATE TRIGGER IF NOT EXISTS memories_ad AFTER DELETE ON memories BEGIN
      INSERT INTO memories_fts(memories_fts, rowid, content, category) VALUES('delete', old.id, old.content, old.category);
    END;
    CREATE TRIGGER IF NOT EXISTS memories_au AFTER UPDATE ON memories BEGIN
      INSERT INTO memories_fts(memories_fts, rowid, content, category) VALUES('delete', old.id, old.content, old.category);
      INSERT INTO memories_fts(rowid, content, category) VALUES (new.id, new.content, new.category);
    END;
  `);

  try {
    db.exec(`INSERT INTO memories_fts(memories_fts) VALUES('rebuild');`);
  } catch {
    // Ignore rebuild errors on empty/locked scenarios
  }

  // Seed default Channel 1 (Tech/Trending) + Channel 2 (Faceless Manga) if empty
  const countRow = db.prepare(`SELECT COUNT(*) AS cnt FROM channels`).get();
  if (countRow && countRow.cnt === 0) {
    const now = new Date().toISOString();
    const seedStmt = db.prepare(`
      INSERT INTO channels (name, category, language, voice_gender, format, visual_style, region_code, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    seedStmt.run('Channel 1 · Trending & AI', 'ai', 'hi', 'male', 'shorts', 'cyber', 'IN', now);
    seedStmt.run('Channel 2 · Faceless Manga Hindi', 'manga', 'hi', 'male', 'shorts', 'manga', 'IN', now);
  }

  return db;
}
