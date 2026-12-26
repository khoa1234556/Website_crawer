import { db } from '../../../lib/db.mjs';
import { readJobItems,readSourceProgress } from '../../../lib/job-progress.mjs';

export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(request:Request) {
  const params=new URL(request.url).searchParams;
  const kind=params.get('kind'),raw=params.get('id') ?? '';
  if(!/^[1-9]\d*$/.test(raw) || !Number.isSafeInteger(Number(raw))) return Response.json({error:'ID không hợp lệ.'},{status:400});
  const id=Number(raw);
  try {
    if(kind==='source') {
      const source=db.prepare('SELECT * FROM sources WHERE id=?').get(id);
      if(!source) return Response.json({error:'Không tìm thấy nguồn.'},{status:404});
      const articles=db.prepare('SELECT a.id,a.title,a.url,a.published_at,a.first_seen_at,a.content_kind,a.index_status FROM articles a JOIN article_sources s ON s.article_id=a.id WHERE s.source_id=? ORDER BY a.first_seen_at DESC LIMIT 500').all(id);
      const jobs=db.prepare('SELECT * FROM jobs WHERE source_id=? ORDER BY id DESC LIMIT 30').all(id);
      return Response.json({source,articles,jobs,...readSourceProgress(db,source)});
    }
    if(kind==='article') {
      const article=db.prepare('SELECT * FROM articles WHERE id=?').get(id);
      if(!article) return Response.json({error:'Không tìm thấy bài viết.'},{status:404});
      const sources=db.prepare('SELECT s.id,s.name,s.url,s.kind,s.article_hosts FROM sources s JOIN article_sources a ON a.source_id=s.id WHERE a.article_id=? ORDER BY s.id').all(id);
      return Response.json({article,sources});
    }
    if(kind==='job') {
      const job=db.prepare('SELECT jobs.*, sources.name AS source_name,sources.url AS source_url,sources.kind AS source_kind FROM jobs JOIN sources ON sources.id=jobs.source_id WHERE jobs.id=?').get(id);
      if(!job) return Response.json({error:'Không tìm thấy lượt thu thập.'},{status:404});
      const queue=db.prepare("SELECT COUNT(*) AS total,SUM(CASE WHEN status='pending' THEN 1 ELSE 0 END) AS pending,SUM(CASE WHEN status='retry' THEN 1 ELSE 0 END) AS retry,SUM(CASE WHEN status='done' THEN 1 ELSE 0 END) AS done FROM rss_article_queue WHERE job_id=?").get(id);
      const queueErrors=db.prepare("SELECT url,error,next_attempt_at FROM rss_article_queue WHERE job_id=? AND status='retry' ORDER BY id LIMIT 100").all(id);
      const rssProgress=readJobItems(db,job);
      return Response.json({job,queue,queueErrors,rssProgress});
    }
    return Response.json({error:'Loại dữ liệu không hợp lệ.'},{status:400});
  } catch { return Response.json({error:'Không thể đọc dữ liệu chi tiết.'},{status:500}); }
}
