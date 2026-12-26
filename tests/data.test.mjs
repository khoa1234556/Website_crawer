import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readDashboard, deleteSource } from '../lib/data.mjs';

function setup() {
  const db=new DatabaseSync(':memory:');
  db.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE sources(id INTEGER PRIMARY KEY, name TEXT, paused INTEGER);
    CREATE TABLE articles(id INTEGER PRIMARY KEY, title TEXT, first_seen_at TEXT);
    CREATE TABLE article_sources(article_id INTEGER REFERENCES articles(id),source_id INTEGER REFERENCES sources(id));
    CREATE TABLE jobs(id INTEGER PRIMARY KEY, source_id INTEGER REFERENCES sources(id), status TEXT, finished_at TEXT, discovered INTEGER);
    CREATE TABLE rss_job_items(job_id INTEGER,first_attempted INTEGER);
    INSERT INTO sources VALUES(1,'Nguồn A',0),(2,'Nguồn B',1);
    INSERT INTO articles VALUES(1,'Bài viết','2026-01-01');
    INSERT INTO article_sources VALUES(1,1),(1,2);
    INSERT INTO jobs VALUES(1,1,'completed','2026-01-01',2),(2,2,'running',NULL,0);`);
  return db;
}
test('đọc dữ liệu tổng quan và gộp tên nhiều nguồn bằng dấu phẩy',()=>{
  const db=setup();
  try {
    const data=readDashboard(db);
    assert.equal(data.articles[0].sources,'Nguồn A, Nguồn B');
    db.prepare("INSERT INTO jobs VALUES(72,1,'completed','2026-01-01',0)").run();
    const job=readDashboard(db).jobs.find(item=>item.id===72);
    assert.equal(job.id,72);assert.equal(job.source_id,1);assert.equal(job.source_name,'Nguồn A');
    assert.equal(data.stats.sources,2); assert.equal(data.stats.running,1); assert.equal(data.stats.discovered,2);
  } finally { db.close(); }
});
test('nguồn đang chạy hiển thị số URL đã xử lý của tác vụ hiện tại',()=>{
 const db=setup();try{
  db.exec("INSERT INTO rss_job_items VALUES(2,1),(2,0),(2,1); INSERT INTO jobs VALUES(3,2,'completed','2026-01-02',0);");
  const source=readDashboard(db).sources.find(item=>item.id===2);
  assert.equal(source.last_job_id,2);assert.equal(source.last_status,'running');assert.equal(source.item_total,3);assert.equal(source.item_attempted,2);
  db.prepare("UPDATE jobs SET status='completed' WHERE id=2").run();
  const finished=readDashboard(db).sources.find(item=>item.id===2);
  assert.equal(finished.last_job_id,3);assert.equal(finished.item_total,null);
 }finally{db.close();}
});
test('xóa nguồn trong giao dịch, giữ bài và ngăn xóa nguồn đang chạy',()=>{
  const db=setup();
  try {
    assert.throws(()=>deleteSource(db,2),/đang crawl/);
    assert.equal(db.prepare('SELECT count(*) AS n FROM sources').get().n,2);
    deleteSource(db,1);
    assert.equal(db.prepare('SELECT count(*) AS n FROM jobs WHERE source_id=1').get().n,0);
    assert.equal(db.prepare('SELECT count(*) AS n FROM articles').get().n,1);
    assert.equal(db.prepare('SELECT count(*) AS n FROM article_sources WHERE source_id=2').get().n,1);
    db.prepare("UPDATE jobs SET status='completed' WHERE source_id=2").run();
    deleteSource(db,2);
    assert.equal(readDashboard(db).articles[0].sources,'Nguồn đã xóa');
    assert.throws(()=>deleteSource(db,99),/Không tìm thấy/);
  } finally { db.close(); }
});
