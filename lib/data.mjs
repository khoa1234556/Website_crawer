export function readDashboard(db) {
  const sources = db.prepare(`WITH progress AS (SELECT job_id,COUNT(*) AS item_total,SUM(first_attempted) AS item_attempted FROM rss_job_items GROUP BY job_id)
    SELECT sources.*,last_job.id AS last_job_id,last_job.status AS last_status,progress.item_total,progress.item_attempted,
    (SELECT finished_at FROM jobs WHERE source_id=sources.id AND finished_at IS NOT NULL ORDER BY id DESC LIMIT 1) AS last_crawled_at
    FROM sources LEFT JOIN jobs last_job ON last_job.id=(SELECT id FROM jobs WHERE source_id=sources.id ORDER BY CASE WHEN status IN ('queued','running') THEN 0 ELSE 1 END,id DESC LIMIT 1)
    LEFT JOIN progress ON progress.job_id=last_job.id ORDER BY sources.id DESC`).all();
  const articles = db.prepare("SELECT articles.*, COALESCE(group_concat(sources.name, ', '), 'Nguồn đã xóa') AS sources FROM articles LEFT JOIN article_sources ON articles.id=article_sources.article_id LEFT JOIN sources ON sources.id=article_sources.source_id GROUP BY articles.id ORDER BY first_seen_at DESC").all();
  const jobs = db.prepare(`WITH progress AS (SELECT job_id,COUNT(*) AS item_total,SUM(first_attempted) AS item_attempted FROM rss_job_items GROUP BY job_id)
    SELECT jobs.*, sources.name AS source_name,progress.item_total,progress.item_attempted FROM jobs JOIN sources ON sources.id=jobs.source_id LEFT JOIN progress ON progress.job_id=jobs.id ORDER BY jobs.id DESC`).all();
  return {
    sources, articles, jobs,
    stats: { sources: sources.length, activeSources: sources.filter(s=>!s.paused).length, pausedSources: sources.filter(s=>s.paused).length, articles: db.prepare('SELECT COUNT(*) AS count FROM articles').get().count, completed: db.prepare("SELECT COUNT(*) AS count FROM jobs WHERE status='completed'").get().count, discovered: db.prepare('SELECT COALESCE(SUM(discovered),0) AS count FROM jobs').get().count, errors: db.prepare("SELECT COUNT(*) AS count FROM jobs WHERE status='error'").get().count, running: db.prepare("SELECT COUNT(*) AS count FROM jobs WHERE status IN ('queued','running')").get().count },
  };
}

export function deleteSource(db, id) {
  db.exec('BEGIN IMMEDIATE');
  try {
    if (db.prepare("SELECT id FROM jobs WHERE source_id=? AND status IN ('queued','running')").get(id)) throw new Error('Nguồn đang crawl, hãy xóa sau khi hoàn tất.');
    db.prepare('DELETE FROM jobs WHERE source_id=?').run(id);
    db.prepare('DELETE FROM article_sources WHERE source_id=?').run(id);
    const result=db.prepare('DELETE FROM sources WHERE id=?').run(id);
    if (!result.changes) throw new Error('Không tìm thấy nguồn.');
    db.exec('COMMIT');
  } catch (error) { db.exec('ROLLBACK'); throw error; }
}
