import { db } from '../../../../lib/db.mjs';

export const runtime='nodejs';
export const dynamic='force-dynamic';
const valid=(id:string)=>/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);
export async function GET(_request:Request,{params}:{params:Promise<{id:string}>}){
  const {id}=await params;if(!valid(id))return Response.json({error:'ID không hợp lệ.'},{status:400});
  const document=db.prepare('SELECT id,filename,file_type,file_size,uploaded_at,ocr_mode,status,error,warnings,indexed_at FROM documents WHERE id=? AND deleted_at IS NULL').get(id);
  if(!document)return Response.json({error:'Không tìm thấy tài liệu.'},{status:404});
  const segments=db.prepare('SELECT segment_index,text,location FROM document_segments WHERE document_id=? ORDER BY segment_index').all(id);
  const jobs=db.prepare('SELECT id,created_at,finished_at,status,error FROM document_jobs WHERE document_id=? ORDER BY id DESC LIMIT 20').all(id);
  return Response.json({document,segments,jobs});
}
export async function DELETE(_request:Request,{params}:{params:Promise<{id:string}>}){
  const {id}=await params;if(!valid(id))return Response.json({error:'ID không hợp lệ.'},{status:400});
  const result=db.prepare("UPDATE documents SET status='deleting',deleted_at=?,retry_at=NULL,error=NULL WHERE id=? AND deleted_at IS NULL").run(new Date().toISOString(),id);
  return result.changes?Response.json({ok:true},{status:202}):Response.json({error:'Không tìm thấy tài liệu.'},{status:404});
}
export async function POST(request:Request,{params}:{params:Promise<{id:string}>}){
  const {id}=await params;if(!valid(id))return Response.json({error:'ID không hợp lệ.'},{status:400});
  let body;try{body=await request.json();}catch{return Response.json({error:'Dữ liệu không hợp lệ.'},{status:400});}
  if(!body || !['auto','force'].includes(body.ocrMode))return Response.json({error:'Chế độ OCR không hợp lệ.'},{status:400});
  try{
    db.exec('BEGIN IMMEDIATE');
    const doc=db.prepare('SELECT status FROM documents WHERE id=? AND deleted_at IS NULL').get(id);
    if(!doc){db.exec('ROLLBACK');return Response.json({error:'Không tìm thấy tài liệu.'},{status:404});}
    if(['extracting','indexing','queued'].includes(doc.status)){db.exec('ROLLBACK');return Response.json({error:'Tài liệu đang được xử lý.'},{status:409});}
    const status=doc.status==='pending_index' && body.ocrMode==='auto'?'pending_index':'queued';
    db.prepare('UPDATE documents SET status=?,ocr_mode=?,error=NULL,retry_at=NULL,indexed_at=NULL WHERE id=?').run(status,body.ocrMode,id);
    db.prepare('INSERT INTO document_jobs(document_id,created_at,status) VALUES (?,?,?)').run(id,new Date().toISOString(),status);
    db.exec('COMMIT');return Response.json({id,status},{status:202});
  }catch{try{db.exec('ROLLBACK');}catch{}return Response.json({error:'Không thể xếp tác vụ.'},{status:500});}
}
