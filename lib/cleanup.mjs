import { statSync,statfsSync,readdirSync,lstatSync } from 'node:fs';
import { join } from 'node:path';
import { DATA_DIR } from './data-root.mjs';
import { getSetting,setSetting,readSettings } from './settings.mjs';

const day=86400000;
const ageWhere="COALESCE(julianday(published_at),julianday(first_seen_at)) < julianday(?)";
export function previewCleanup(db,days,now=Date.now()){
 if(![7,14,21,30].includes(days))throw new Error('Thời hạn không hợp lệ.');
 const cutoff=new Date(now-days*day).toISOString();
 return {cutoff,count:db.prepare(`SELECT COUNT(*) AS n FROM articles WHERE ${ageWhere}`).get(cutoff).n};
}
export function previewPeriods(db,now=Date.now()){
 const cutoffs=[7,14,21,30].map(days=>new Date(now-days*day).toISOString());
 const row=db.prepare(`SELECT COUNT(*) AS total,${[7,14,21,30].map(days=>`COALESCE(SUM(CASE WHEN ${ageWhere} THEN 1 ELSE 0 END),0) AS d${days}`).join(',')} FROM articles`).get(...cutoffs);
 return {total:row.total,counts:Object.fromEntries([7,14,21,30].map((days,index)=>[days,{count:row[`d${days}`],cutoff:cutoffs[index]}]))};
}
export function createCleanup(db,{kind,days=0,now=Date.now()}){
 if(!['all','retention'].includes(kind))throw new Error('Loại dọn dẹp không hợp lệ.');
 const cutoff=kind==='retention'?previewCleanup(db,days,now).cutoff:null;
 db.exec('BEGIN IMMEDIATE');
 try{
  const id=Number(db.prepare('INSERT INTO cleanup_jobs(kind,created_at,cutoff) VALUES(?,?,?)').run(kind,new Date(now).toISOString(),cutoff).lastInsertRowid);
  db.exec('COMMIT');return id;
 }catch(error){db.exec('ROLLBACK');throw error;}
}
export function scheduleCleanup(db,now=Date.now()){
 const {retentionDays}=readSettings(db);if(!retentionDays)return null;
 const last=Date.parse(getSetting(db,'retention_last_run',''));
 if(Number.isFinite(last) && now-last<day)return null;
 if(db.prepare("SELECT id FROM cleanup_jobs WHERE status IN ('queued','running','retry')").get())return null;
 const id=createCleanup(db,{kind:'retention',days:retentionDays,now});
 setSetting(db,'retention_last_run',new Date(now).toISOString());return id;
}
function fileSize(path){try{return statSync(path).size;}catch(error){if(error.code==='ENOENT')return 0;throw error;}}
function uploadSize(path){try{return readdirSync(path,{withFileTypes:true}).reduce((sum,entry)=>{const full=join(path,entry.name);return sum+(entry.isFile()?lstatSync(full).size:entry.isDirectory()?uploadSize(full):0);},0);}catch(error){if(error.code==='ENOENT')return 0;throw error;}}
export function storageInfo(db){
 const dbPath=join(DATA_DIR,'market-news.sqlite');const fileBytes=fileSize(dbPath),walBytes=fileSize(`${dbPath}-wal`),shmBytes=fileSize(`${dbPath}-shm`);
 const pageSize=Number(db.prepare('PRAGMA page_size').get().page_size),freePages=Number(db.prepare('PRAGMA freelist_count').get().freelist_count);
 let disk=null;try{const s=statfsSync(DATA_DIR);disk={total:s.blocks*s.bsize,free:s.bavail*s.bsize};}catch{/* filesystem may not expose capacity */}
 const reference=disk?Math.min(10*1024**3,Math.floor(disk.total*0.1)):null;
 const warnings=[];if(disk && disk.free<Math.max(2*1024**3,disk.total*0.1))warnings.push('Ổ dữ liệu còn ít chỗ trống.');
 if(reference && fileBytes+walBytes>=reference)warnings.push('SQLite đã vượt ngưỡng tham khảo theo dung lượng ổ; đây không phải giới hạn tốc độ truy vấn.');
 return {fileBytes,walBytes,shmBytes,reusableBytes:pageSize*freePages,uploadBytes:uploadSize(join(DATA_DIR,'uploads')),disk,referenceBytes:reference,warnings};
}
export async function processCleanup(db,vector,{now=Date.now()}={}){
 const job=db.prepare("SELECT * FROM cleanup_jobs WHERE status IN ('queued','running','retry') ORDER BY id LIMIT 1").get();
 if(!job)return false;
 if(job.next_attempt_at && Date.parse(job.next_attempt_at)>now)return true;
 db.prepare("UPDATE cleanup_jobs SET status='running',started_at=COALESCE(started_at,?),error=NULL,next_attempt_at=NULL WHERE id=?").run(new Date(now).toISOString(),job.id);
 let committed=false;
 try{
  if(!job.snapshot_ready){
   db.exec('BEGIN IMMEDIATE');
   try{
    if(job.cutoff)db.prepare(`INSERT OR IGNORE INTO cleanup_targets(job_id,article_id,url) SELECT ?,id,url FROM articles WHERE ${ageWhere}`).run(job.id,job.cutoff);
    else db.prepare('INSERT OR IGNORE INTO cleanup_targets(job_id,article_id,url) SELECT ?,id,url FROM articles').run(job.id);
    db.prepare('UPDATE cleanup_jobs SET total=(SELECT COUNT(*) FROM cleanup_targets WHERE job_id=?),snapshot_ready=1 WHERE id=?').run(job.id,job.id);
    db.exec('COMMIT');
   }catch(error){db.exec('ROLLBACK');throw error;}
  }
  const targets=db.prepare('SELECT article_id,url FROM cleanup_targets WHERE job_id=? ORDER BY article_id').all(job.id);
  await vector.deleteArticles(targets.map(item=>item.article_id));
  db.exec('BEGIN IMMEDIATE');
  try{
   const unlink=db.prepare('DELETE FROM article_sources WHERE article_id=?'),queue=db.prepare('DELETE FROM rss_article_queue WHERE url=?'),del=db.prepare('DELETE FROM articles WHERE id=? AND url=?');
   const clearTarget=db.prepare('UPDATE jobs SET target_article_id=NULL WHERE target_article_id=?');let deleted=0;
   for(const item of targets){unlink.run(item.article_id);queue.run(item.url);clearTarget.run(item.article_id);deleted+=Number(del.run(item.article_id,item.url).changes);}
   if(job.kind==='all')db.prepare('DELETE FROM rss_article_queue').run();
   db.prepare('DELETE FROM cleanup_targets WHERE job_id=?').run(job.id);
   db.prepare("UPDATE cleanup_jobs SET status='completed',deleted=?,finished_at=? WHERE id=?").run(deleted,new Date().toISOString(),job.id);
   db.exec('COMMIT');committed=true;
  }catch(error){db.exec('ROLLBACK');throw error;}
  let message='Chưa thu hồi dung lượng tệp SQLite; các trang trống có thể được tái sử dụng.';
  if(targets.length){try{const info=storageInfo(db);if(info.disk && info.disk.free>info.fileBytes*2+2*1024**3){db.exec('PRAGMA wal_checkpoint(PASSIVE)');db.exec('VACUUM');message='Đã tối ưu tệp SQLite.';}}catch(error){message=`Chưa tối ưu SQLite: ${error.message}`;}}
  db.prepare('UPDATE cleanup_jobs SET storage_message=? WHERE id=?').run(message,job.id);
 }catch(error){if(committed)console.error(`Không cập nhật được thông tin tối ưu SQLite: ${error.message}`);else db.prepare("UPDATE cleanup_jobs SET status='retry',error=?,next_attempt_at=? WHERE id=?").run(String(error.message ?? error).slice(0,1500),new Date(now+30000).toISOString(),job.id);}
 return true;
}
