import { createHash } from 'node:crypto';

// The fixture deliberately never makes network requests.
export const fixtureArticles = [
  { url: 'https://example.com/thi-truong/1', title: 'Giá cà phê tăng', content: 'Giá cà phê trong nước tăng do nguồn cung giảm. Nông dân theo dõi thị trường.', publishedAt: '2026-01-01T00:00:00.000Z', externalId: 'fixture-1' },
  { url: 'https://example.com/thi-truong/2', title: 'Thị trường lúa gạo', content: 'Xuất khẩu gạo tăng trong tháng này. Doanh nghiệp chú ý nhu cầu quốc tế.', publishedAt: '2026-01-02T00:00:00.000Z', externalId: 'fixture-2' },
];
export function contentHash(content) { return createHash('sha256').update(content.normalize('NFC').replace(/\s+/g, ' ').trim()).digest('hex'); }
export function saveFixture(db, sourceId, articles = fixtureArticles) {
  let created = 0, updated = 0;
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const article of articles) {
      const hash = contentHash(article.content);
      const old = db.prepare('SELECT id, content_hash,content_kind FROM articles WHERE url = ?').get(article.url);
      let id;
      if (!old) {
        id = Number(db.prepare('INSERT INTO articles (url,title,content,content_hash,published_at,first_seen_at,content_kind) VALUES (?,?,?,?,?,?,?)').run(article.url, article.title, article.content, hash, article.publishedAt, new Date().toISOString(), article.contentKind ?? 'unknown').lastInsertRowid);
        created++;
      } else {
        id = old.id;
        const downgrade=old.content_kind==='full' && article.contentKind==='summary';
        if (!downgrade && (old.content_hash !== hash || old.content_kind !== (article.contentKind ?? 'unknown'))) {
          db.prepare("UPDATE articles SET title=?,content=?,content_hash=?,published_at=COALESCE(?,published_at),content_kind=?,indexed_at=NULL,index_status='pending' WHERE id=?").run(article.title, article.content, hash, article.publishedAt, article.contentKind ?? 'unknown', id);
          updated++;
        }
      }
      db.prepare('INSERT OR IGNORE INTO article_sources (article_id,source_id,external_id) VALUES (?,?,?)').run(id, sourceId, article.externalId);
    }
    db.exec('COMMIT');
    return { discovered: articles.length, created, updated };
  } catch (error) { db.exec('ROLLBACK'); throw error; }
}
