import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { contentHash, fixtureArticles, saveFixture } from '../lib/fixture.mjs';

function setup() {
 const db = new DatabaseSync(':memory:');
 db.exec(`CREATE TABLE articles (id INTEGER PRIMARY KEY,url TEXT UNIQUE,title TEXT,content TEXT,content_hash TEXT,published_at TEXT,first_seen_at TEXT,indexed_at TEXT,index_status TEXT DEFAULT 'pending',content_kind TEXT); CREATE TABLE article_sources (article_id INTEGER,source_id INTEGER,external_id TEXT,PRIMARY KEY(article_id,source_id));`);
 return db;
}
test('hai bài mới, chạy lại không trùng và cập nhật nội dung', () => {
 const db=setup();
 assert.deepEqual(saveFixture(db,1),{discovered:2,created:2,updated:0});
 assert.deepEqual(saveFixture(db,1),{discovered:2,created:0,updated:0});
 db.prepare("UPDATE articles SET indexed_at='2026', index_status='indexed' WHERE id=1").run();
 const modified=fixtureArticles.map((item,i)=>i===0?{...item,content:item.content+' Đã thay đổi.'}:item);
 assert.deepEqual(saveFixture(db,1,modified),{discovered:2,created:0,updated:1});
 const row=db.prepare('SELECT indexed_at,index_status FROM articles WHERE id=1').get();
 assert.equal(row.indexed_at,null); assert.equal(row.index_status,'pending');
 saveFixture(db,2); assert.equal(db.prepare('SELECT count(*) AS n FROM article_sources').get().n,4);
 db.close();
});
test('hash bỏ qua khác biệt khoảng trắng',()=>assert.equal(contentHash('Xin   chào'),contentHash('Xin chào')));
