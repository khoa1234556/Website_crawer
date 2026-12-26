import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DATA_DIR } from './data-root.mjs';

mkdirSync(DATA_DIR, { recursive: true });
export const db = new DatabaseSync(join(DATA_DIR, 'market-news.sqlite'));
db.exec('PRAGMA busy_timeout=10000; PRAGMA foreign_keys=ON;');
// Switching journal mode can fail immediately when another process initializes
// the same new database, even with SQLite's busy timeout enabled.
const waitBuffer = new Int32Array(new SharedArrayBuffer(4));
for (let attempt=0;;attempt++) {
  try { db.exec('PRAGMA journal_mode=WAL;'); break; }
  catch (error) {
    if (error.errcode !== 5 || attempt >= 99) throw error;
    Atomics.wait(waitBuffer,0,0,100);
  }
}
db.exec(`
CREATE TABLE IF NOT EXISTS sources (id INTEGER PRIMARY KEY, name TEXT NOT NULL, url TEXT NOT NULL UNIQUE, kind TEXT NOT NULL, paused INTEGER NOT NULL DEFAULT 0, interval_minutes INTEGER NOT NULL DEFAULT 60, next_run_at TEXT);
CREATE TABLE IF NOT EXISTS articles (id INTEGER PRIMARY KEY, url TEXT NOT NULL UNIQUE, title TEXT NOT NULL, content TEXT NOT NULL, content_hash TEXT NOT NULL, published_at TEXT, first_seen_at TEXT NOT NULL, indexed_at TEXT, index_status TEXT NOT NULL DEFAULT 'pending');
CREATE TABLE IF NOT EXISTS article_sources (article_id INTEGER NOT NULL REFERENCES articles(id), source_id INTEGER NOT NULL REFERENCES sources(id), external_id TEXT, PRIMARY KEY(article_id,source_id));
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS documents (id TEXT PRIMARY KEY, filename TEXT NOT NULL, storage_name TEXT NOT NULL UNIQUE, file_hash TEXT NOT NULL UNIQUE, file_type TEXT NOT NULL, file_size INTEGER NOT NULL, uploaded_at TEXT NOT NULL, ocr_mode TEXT NOT NULL DEFAULT 'auto', status TEXT NOT NULL DEFAULT 'queued', error TEXT, content_hash TEXT, indexed_at TEXT, index_model TEXT, retry_at TEXT, deleted_at TEXT);
CREATE TABLE IF NOT EXISTS document_segments (document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE, segment_index INTEGER NOT NULL, text TEXT NOT NULL, location TEXT NOT NULL, PRIMARY KEY(document_id,segment_index));
CREATE TABLE IF NOT EXISTS document_collections (document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE, collection TEXT NOT NULL, PRIMARY KEY(document_id,collection));
CREATE TABLE IF NOT EXISTS document_jobs (id INTEGER PRIMARY KEY, document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE, created_at TEXT NOT NULL, finished_at TEXT, status TEXT NOT NULL, error TEXT);
CREATE TABLE IF NOT EXISTS jobs (id INTEGER PRIMARY KEY, source_id INTEGER NOT NULL REFERENCES sources(id), status TEXT NOT NULL DEFAULT 'queued', created_at TEXT NOT NULL, started_at TEXT, finished_at TEXT, discovered INTEGER NOT NULL DEFAULT 0, new_count INTEGER NOT NULL DEFAULT 0, updated_count INTEGER NOT NULL DEFAULT 0, indexed_count INTEGER NOT NULL DEFAULT 0, error TEXT);
CREATE TABLE IF NOT EXISTS rss_article_queue (id INTEGER PRIMARY KEY, source_id INTEGER NOT NULL REFERENCES sources(id) ON DELETE CASCADE, job_id INTEGER REFERENCES jobs(id) ON DELETE SET NULL, url TEXT NOT NULL, external_id TEXT, published_at TEXT, status TEXT NOT NULL DEFAULT 'pending', attempts INTEGER NOT NULL DEFAULT 0, next_attempt_at TEXT, error TEXT, UNIQUE(source_id,url));
CREATE TABLE IF NOT EXISTS rss_job_items (id INTEGER PRIMARY KEY,job_id INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,source_id INTEGER NOT NULL,url TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'pending',first_attempted INTEGER NOT NULL DEFAULT 0,error TEXT,next_attempt_at TEXT,UNIQUE(job_id,url));
CREATE INDEX IF NOT EXISTS rss_job_items_source_url ON rss_job_items(source_id,url,status);
CREATE TABLE IF NOT EXISTS cleanup_jobs (id INTEGER PRIMARY KEY,kind TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'queued',created_at TEXT NOT NULL,started_at TEXT,finished_at TEXT,cutoff TEXT,total INTEGER NOT NULL DEFAULT 0,deleted INTEGER NOT NULL DEFAULT 0,error TEXT,next_attempt_at TEXT,storage_message TEXT,snapshot_ready INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS cleanup_targets (job_id INTEGER NOT NULL REFERENCES cleanup_jobs(id) ON DELETE CASCADE,article_id INTEGER NOT NULL,url TEXT NOT NULL,PRIMARY KEY(job_id,article_id));
CREATE UNIQUE INDEX IF NOT EXISTS one_active_cleanup ON cleanup_jobs((1)) WHERE status IN ('queued','running','retry');
CREATE UNIQUE INDEX IF NOT EXISTS one_active_job_per_source ON jobs(source_id) WHERE status IN ('queued','running');`);
db.exec('BEGIN IMMEDIATE');
try {
  if (!db.prepare('PRAGMA table_info(articles)').all().some(column => column.name === 'content_kind')) db.exec("ALTER TABLE articles ADD COLUMN content_kind TEXT NOT NULL DEFAULT 'unknown'");
  if (!db.prepare('PRAGMA table_info(articles)').all().some(column => column.name === 'last_seen_at')) db.exec('ALTER TABLE articles ADD COLUMN last_seen_at TEXT');
  if (!db.prepare('PRAGMA table_info(sources)').all().some(column => column.name === 'retry_after_at')) db.exec('ALTER TABLE sources ADD COLUMN retry_after_at TEXT');
  if (!db.prepare('PRAGMA table_info(sources)').all().some(column => column.name === 'enrich_cursor')) db.exec('ALTER TABLE sources ADD COLUMN enrich_cursor INTEGER NOT NULL DEFAULT 0');
  if (!db.prepare('PRAGMA table_info(sources)').all().some(column => column.name === 'article_hosts')) db.exec("ALTER TABLE sources ADD COLUMN article_hosts TEXT NOT NULL DEFAULT '[]'");
  if (!db.prepare('PRAGMA table_info(sources)').all().some(column => column.name === 'article_date_url')) db.exec('ALTER TABLE sources ADD COLUMN article_date_url TEXT');
  if (!db.prepare('PRAGMA table_info(sources)').all().some(column => column.name === 'article_published_at')) db.exec('ALTER TABLE sources ADD COLUMN article_published_at TEXT');
  if (!db.prepare('PRAGMA table_info(jobs)').all().some(column => column.name === 'job_type')) db.exec("ALTER TABLE jobs ADD COLUMN job_type TEXT NOT NULL DEFAULT 'crawl'");
  if (!db.prepare('PRAGMA table_info(jobs)').all().some(column => column.name === 'target_article_id')) db.exec('ALTER TABLE jobs ADD COLUMN target_article_id INTEGER');
  if (!db.prepare('PRAGMA table_info(jobs)').all().some(column => column.name === 'feed_loaded')) db.exec('ALTER TABLE jobs ADD COLUMN feed_loaded INTEGER NOT NULL DEFAULT 0');
  if (!db.prepare('PRAGMA table_info(jobs)').all().some(column => column.name === 'has_url_snapshot')) db.exec('ALTER TABLE jobs ADD COLUMN has_url_snapshot INTEGER NOT NULL DEFAULT 0');
  if (!db.prepare('PRAGMA table_info(jobs)').all().some(column => column.name === 'skip_reason')) db.exec('ALTER TABLE jobs ADD COLUMN skip_reason TEXT');
  if (!db.prepare('PRAGMA table_info(documents)').all().some(column => column.name === 'warnings')) db.exec('ALTER TABLE documents ADD COLUMN warnings TEXT');
  if (!db.prepare('PRAGMA table_info(cleanup_jobs)').all().some(column => column.name === 'snapshot_ready')) db.exec('ALTER TABLE cleanup_jobs ADD COLUMN snapshot_ready INTEGER NOT NULL DEFAULT 0');
  db.exec('COMMIT');
} catch (error) { db.exec('ROLLBACK'); throw error; }
