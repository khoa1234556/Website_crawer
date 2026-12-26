import { db } from '../../../lib/db.mjs';
import { previewPeriods,createCleanup,storageInfo } from '../../../lib/cleanup.mjs';
import { readSettings,setSetting,RETENTION_DAYS,validCrawlTimeout,validCrawlMaxAge } from '../../../lib/settings.mjs';
import { listChatModels } from '../../../lib/chat.mjs';

export const runtime='nodejs';
export const dynamic='force-dynamic';
function sameOrigin(request:Request){const origin=request.headers.get('origin');if(!origin)return true;try{return new URL(origin).origin===new URL(request.url).origin;}catch{return false;}}
export async function GET(request:Request){
 try{
  if(new URL(request.url).searchParams.get('view')==='appearance')return Response.json({theme:readSettings(db).theme});
  const settings=readSettings(db),{counts,total}=previewPeriods(db);
  const cleanup=db.prepare('SELECT * FROM cleanup_jobs ORDER BY id DESC LIMIT 1').get() ?? null;
  return Response.json({settings,counts,total,cleanup,storage:storageInfo(db)});
 }catch{return Response.json({error:'Không thể đọc cài đặt hoặc dung lượng.'},{status:500});}
}
export async function PUT(request:Request){
 try{
  if(!sameOrigin(request))return Response.json({error:'Nguồn yêu cầu không hợp lệ.'},{status:403});
  if(!request.headers.get('content-type')?.toLowerCase().startsWith('application/json'))return Response.json({error:'Yêu cầu JSON không hợp lệ.'},{status:415});
  const body=await request.json();if(!body || typeof body!=='object' || Array.isArray(body))throw new Error('Cài đặt không hợp lệ.');
  if(body.retentionDays!==undefined && ![0,...RETENTION_DAYS].includes(body.retentionDays))throw new Error('Thời hạn lưu trữ không hợp lệ.');
  if(body.theme!==undefined && !['light','dark','system'].includes(body.theme))throw new Error('Giao diện không hợp lệ.');
  if(body.crawlTimeoutSeconds!==undefined && !validCrawlTimeout(body.crawlTimeoutSeconds))throw new Error('Thời gian chờ phải là số nguyên từ 5 đến 300 giây.');
  if(body.crawlMaxAgeDays!==undefined && !validCrawlMaxAge(body.crawlMaxAgeDays))throw new Error('Giới hạn tuổi bài phải là số nguyên từ 0 đến 3650 ngày.');
  if(body.chatModel!==undefined){if(typeof body.chatModel!=='string' || !(await listChatModels()).includes(body.chatModel))throw new Error('Model chat chưa có trong Ollama local.');}
  db.exec('BEGIN IMMEDIATE');try{
   if(body.retentionDays!==undefined){setSetting(db,'retention_days',body.retentionDays);setSetting(db,'retention_last_run',new Date().toISOString());}
   if(body.theme!==undefined)setSetting(db,'theme',body.theme);
   if(body.chatModel!==undefined)setSetting(db,'chat_default_model',body.chatModel);
   if(body.crawlTimeoutSeconds!==undefined)setSetting(db,'crawl_timeout_seconds',body.crawlTimeoutSeconds);
   if(body.crawlMaxAgeDays!==undefined)setSetting(db,'crawl_max_age_days',body.crawlMaxAgeDays);
   db.exec('COMMIT');
  }catch(error){db.exec('ROLLBACK');throw error;}
  return Response.json({settings:readSettings(db)});
 }catch(error){return Response.json({error:error instanceof Error?error.message:'Không thể lưu cài đặt.'},{status:400});}
}
export async function POST(request:Request){
 try{
  if(!sameOrigin(request))return Response.json({error:'Nguồn yêu cầu không hợp lệ.'},{status:403});
  if(!request.headers.get('content-type')?.toLowerCase().startsWith('application/json'))return Response.json({error:'Yêu cầu JSON không hợp lệ.'},{status:415});
  const body=await request.json();if(body?.action!=='clearArticles' || body?.confirmation!=='XÓA TẤT CẢ')return Response.json({error:'Xác nhận xóa chưa chính xác.'},{status:400});
  const id=createCleanup(db,{kind:'all'});return Response.json({id},{status:202});
 }catch(error){const message=String(error);return Response.json({error:message.includes('UNIQUE constraint')?'Đã có tác vụ dọn dẹp đang chạy hoặc chờ thử lại.':'Không thể tạo tác vụ dọn dẹp.'},{status:409});}
}
