import Busboy from 'busboy';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createWriteStream } from 'node:fs';
import { unlink } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { DocumentInputError, MAX_FILE_BYTES, prepareUploadDirectory, temporaryUploadPath, registerDocument } from './documents.mjs';

export async function receiveUpload(request,db){
  if(!request.body)throw new DocumentInputError('Không có dữ liệu tải lên.');
  await prepareUploadDirectory();
  const tempPath=temporaryUploadPath();let filename='',size=0,ocrMode='auto',fileTask=null,issue=null,fileError=null;
  const hash=createHash('sha256');
  try{
    let parser;
    try{parser=Busboy({headers:Object.fromEntries(request.headers),limits:{files:1,fields:2,parts:3,fileSize:MAX_FILE_BYTES,fieldSize:100}});}
    catch{throw new DocumentInputError('Yêu cầu tải lên không hợp lệ.');}
    parser.on('field',(name,value)=>{if(name==='ocrMode')ocrMode=value;});
    parser.on('filesLimit',()=>{issue='Chỉ tải một tệp trong mỗi yêu cầu.';});
    parser.on('partsLimit',()=>{issue='Quá nhiều dữ liệu trong yêu cầu.';});
    parser.on('fieldsLimit',()=>{issue='Quá nhiều trường trong yêu cầu.';});
    parser.on('file',(name,file,info)=>{
      if(name!=='file'){issue='Trường tệp không hợp lệ.';file.resume();return;}
      filename=info.filename;
      file.on('limit',()=>{issue='Tệp vượt giới hạn 25 MB.';});
      const meter=new Transform({transform(chunk,_encoding,callback){size+=chunk.length;hash.update(chunk);callback(null,chunk);}});
      fileTask=pipeline(file,meter,createWriteStream(tempPath,{flags:'wx'})).catch(error=>{fileError=error;});
    });
    await new Promise((resolve,reject)=>{
      parser.once('error',reject);parser.once('close',resolve);
      const input=Readable.fromWeb(request.body);input.once('error',error=>parser.destroy(error));input.pipe(parser);
    });
    if(fileTask)await fileTask;
    if(fileError)throw fileError;
    if(issue)throw new DocumentInputError(issue);
    if(!filename||!fileTask)throw new DocumentInputError('Hãy chọn một tệp.');
    return await registerDocument(db,{tempPath,filename,size,hash:hash.digest('hex'),ocrMode});
  }finally{await unlink(tempPath).catch(()=>{});}
}
