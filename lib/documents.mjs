import { mkdir, open, rename, unlink, readdir, stat } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import yauzl from 'yauzl';
import { DATA_DIR } from './data-root.mjs';

export const MAX_FILE_BYTES=25*1024*1024;
export const UPLOAD_DIR=join(DATA_DIR,'uploads');
export class DocumentInputError extends Error {}
const TYPES={'.pdf':'pdf','.docx':'docx','.xlsx':'xlsx','.png':'png','.jpg':'jpeg','.jpeg':'jpeg'};
export async function prepareUploadDirectory(){await mkdir(UPLOAD_DIR,{recursive:true});}
export async function cleanupOrphanUploads(db,{now=Date.now()}={}){
  await prepareUploadDirectory();
  const known=new Set(db.prepare('SELECT storage_name FROM documents').all().map(row=>row.storage_name));
  for(const name of await readdir(UPLOAD_DIR)){
    const generated=/^(?:\.[0-9a-f-]{36}\.upload|[0-9a-f-]{36}\.(?:pdf|docx|xlsx|png|jpg|jpeg))$/i.test(name);
    if(!generated || known.has(name))continue;
    const path=join(UPLOAD_DIR,name);
    try{const entry=await stat(path);if(entry.isFile() && now-entry.mtimeMs>24*60*60*1000)await unlink(path);}catch(error){if(error.code!=='ENOENT')throw error;}
  }
}
export function temporaryUploadPath(){return join(UPLOAD_DIR,`.${randomUUID()}.upload`);}
export function documentPath(storageName){
  if(!/^[0-9a-f-]{36}\.(pdf|docx|xlsx|png|jpg|jpeg)$/i.test(storageName)) throw new Error('Tên tệp lưu không hợp lệ.');
  return join(UPLOAD_DIR,storageName);
}
async function validateZip(path,kind) {
  return new Promise((resolve,reject)=>{
    yauzl.open(path,{lazyEntries:true,validateEntrySizes:true},(error,zip)=>{
      if(error)return reject(new DocumentInputError('Tệp Office không phải ZIP hợp lệ.'));
      let count=0,total=0,actualTotal=0,foundContent=false,foundMain=false,settled=false;const names=new Set();
      const fail=message=>{if(!settled){settled=true;zip.close();reject(new DocumentInputError(message));}};
      zip.on('entry',entry=>{
        count++;total+=entry.uncompressedSize;
        if(count>5000 || total>200*1024*1024) return fail('Tệp Office vượt giới hạn giải nén.');
        if(entry.generalPurposeBitFlag & 1) return fail('Tệp Office được mã hóa hoặc có mật khẩu.');
        if(entry.fileName.includes('\\') || entry.fileName.startsWith('/') || /(^|\/)\.\.(\/|$)/.test(entry.fileName) || /^[a-z]:/i.test(entry.fileName)) return fail('Tệp Office chứa đường dẫn không hợp lệ.');
        if(names.has(entry.fileName))return fail('Tệp Office chứa mục trùng lặp.');names.add(entry.fileName);
        if(/vbaProject\.bin$/i.test(entry.fileName)) return fail('Tệp chứa macro không được hỗ trợ.');
        if(entry.fileName==='[Content_Types].xml') foundContent=true;
        if(entry.fileName===(kind==='docx'?'word/document.xml':'xl/workbook.xml')) foundMain=true;
        if(entry.fileName.endsWith('/')){zip.readEntry();return;}
        zip.openReadStream(entry,(readError,stream)=>{
          if(readError)return fail('Không thể đọc tệp Office.');
          stream.on('data',chunk=>{actualTotal+=chunk.length;if(actualTotal>200*1024*1024){stream.destroy();fail('Tệp Office vượt giới hạn giải nén.');}});
          stream.on('error',()=>fail('Tệp Office có dữ liệu nén không hợp lệ.'));
          stream.on('end',()=>{if(!settled)zip.readEntry();});
        });
      });
      zip.on('error',()=>fail('Tệp Office không hợp lệ.'));
      zip.on('end',()=>{if(settled)return;settled=true;if(!foundContent||!foundMain)reject(new DocumentInputError('Nội dung không khớp định dạng Office.'));else resolve();});
      zip.readEntry();
    });
  });
}
export async function validateDocument(path,filename,size){
  if(!Number.isSafeInteger(size)||size<1||size>MAX_FILE_BYTES) throw new DocumentInputError('Tệp rỗng hoặc vượt 25 MB.');
  const safe=basename(String(filename).replace(/\\/g,'/')).replace(/[\u0000-\u001f\u007f]/g,'').slice(0,200);
  const ext=extname(safe).toLowerCase(),type=TYPES[ext];
  if(!type)throw new DocumentInputError('Chỉ hỗ trợ PDF, DOCX, XLSX, PNG và JPEG.');
  const handle=await open(path,'r');const head=Buffer.alloc(12);let length;
  try{length=(await handle.read(head,0,12,0)).bytesRead;}finally{await handle.close();}
  const valid=type==='pdf'?head.subarray(0,5).toString()==='%PDF-':type==='png'?head.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):type==='jpeg'?head[0]===255&&head[1]===216&&head[2]===255:length>=4&&head.subarray(0,4).equals(Buffer.from([80,75,3,4]));
  if(!valid)throw new DocumentInputError('Nội dung tệp không khớp phần mở rộng.');
  if(type==='docx'||type==='xlsx')await validateZip(path,type);
  return {filename:safe,type,ext};
}
export async function registerDocument(db,{tempPath,filename,size,hash,ocrMode='auto'}){
  if(!['auto','force'].includes(ocrMode))throw new DocumentInputError('Chế độ OCR không hợp lệ.');
  const info=await validateDocument(tempPath,filename,size);
  const existing=db.prepare('SELECT id,filename,status,deleted_at FROM documents WHERE file_hash=?').get(hash);
  if(existing){if(existing.deleted_at)throw new DocumentInputError('Tệp đang được xóa; hãy thử lại sau.');return {id:existing.id,duplicate:true,filename:existing.filename,status:existing.status};}
  const id=randomUUID(),storageName=id+info.ext,finalPath=documentPath(storageName);
  await rename(tempPath,finalPath);
  try{
    db.exec('BEGIN IMMEDIATE');
    db.prepare("INSERT INTO documents(id,filename,storage_name,file_hash,file_type,file_size,uploaded_at,ocr_mode,status) VALUES (?,?,?,?,?,?,?,?,'queued')").run(id,info.filename,storageName,hash,info.type,size,new Date().toISOString(),ocrMode);
    db.prepare("INSERT INTO document_jobs(document_id,created_at,status) VALUES (?,?,'queued')").run(id,new Date().toISOString());
    db.exec('COMMIT');
  }catch(error){try{db.exec('ROLLBACK');}catch{}await unlink(finalPath).catch(()=>{});throw error;}
  return {id,duplicate:false,filename:info.filename,status:'queued'};
}
