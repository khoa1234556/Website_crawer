import { createReadStream } from 'node:fs';
import { Readable } from 'node:stream';
import { db } from '../../../../../lib/db.mjs';
import { documentPath } from '../../../../../lib/documents.mjs';

export const runtime='nodejs';
export async function GET(_request:Request,{params}:{params:Promise<{id:string}>}){
  const {id}=await params;
  if(!/^[0-9a-f-]{36}$/i.test(id))return Response.json({error:'ID không hợp lệ.'},{status:400});
  const doc=db.prepare('SELECT filename,storage_name FROM documents WHERE id=? AND deleted_at IS NULL').get(id);
  if(!doc)return Response.json({error:'Không tìm thấy tài liệu.'},{status:404});
  const stream=createReadStream(documentPath(doc.storage_name));
  const filename=encodeURIComponent(doc.filename).replace(/[!'()*]/g,(character:string)=>`%${character.charCodeAt(0).toString(16).toUpperCase()}`);
  return new Response(Readable.toWeb(stream) as ReadableStream,{headers:{'Content-Type':'application/octet-stream','Content-Disposition':`attachment; filename="document"; filename*=UTF-8''${filename}`,'X-Content-Type-Options':'nosniff','Cache-Control':'no-store'}});
}
