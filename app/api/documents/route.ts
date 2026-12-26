import { db } from '../../../lib/db.mjs';
import { DocumentInputError } from '../../../lib/documents.mjs';
import { receiveUpload } from '../../../lib/upload.mjs';

export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(){
  try{return Response.json({documents:db.prepare('SELECT id,filename,file_type,file_size,uploaded_at,status,error,warnings,indexed_at,deleted_at FROM documents ORDER BY uploaded_at DESC,id DESC').all()});}
  catch{return Response.json({error:'Không thể đọc danh sách tài liệu.'},{status:500});}
}
export async function POST(request:Request){
  try {const result=await receiveUpload(request,db);return Response.json(result,{status:result.duplicate?200:202});}
  catch(error){return Response.json({error:error instanceof DocumentInputError?error.message:'Không thể lưu tệp tải lên.'},{status:error instanceof DocumentInputError?400:500});}
}
