import { unlink } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { extractDocument } from './document-extract.mjs';
import { documentPath } from './documents.mjs';

export function recoverDocuments(db){
  db.prepare("UPDATE documents SET status='queued' WHERE status='extracting' AND deleted_at IS NULL").run();
  db.prepare("UPDATE documents SET status='pending_index' WHERE status='indexing' AND deleted_at IS NULL").run();
}
function jobUpdate(db,id,status,error=null){db.prepare('UPDATE document_jobs SET status=?,error=?,finished_at=? WHERE id=(SELECT id FROM document_jobs WHERE document_id=? ORDER BY id DESC LIMIT 1)').run(status,error,['completed','error'].includes(status)?new Date().toISOString():null,id);}
export async function processOneDocument(db,vector,{extract=extractDocument,removeFile=unlink}={}){
  const doc=db.prepare("SELECT * FROM documents WHERE status IN ('queued','pending_index','deleting') AND (retry_at IS NULL OR retry_at<=?) ORDER BY CASE status WHEN 'deleting' THEN 0 ELSE 1 END,uploaded_at LIMIT 1").get(new Date().toISOString());
  if(!doc)return false;
  if(doc.status==='deleting'){
    try{
      const collections=db.prepare('SELECT collection FROM document_collections WHERE document_id=?').all(doc.id);
      for(const item of collections)await vector.deleteDocument(doc.id,item.collection);
      await removeFile(documentPath(doc.storage_name)).catch(error=>{if(error.code!=='ENOENT')throw error;});
      db.prepare('DELETE FROM documents WHERE id=? AND deleted_at IS NOT NULL').run(doc.id);
    }catch(error){db.prepare("UPDATE documents SET error=?,retry_at=? WHERE id=?").run(String(error.message).slice(0,1000),new Date(Date.now()+30000).toISOString(),doc.id);}
    return true;
  }
  if(doc.status==='queued'){
    db.prepare("UPDATE documents SET status='extracting',error=NULL,retry_at=NULL WHERE id=? AND status='queued'").run(doc.id);jobUpdate(db,doc.id,'extracting');
    try{
      const result=await extract(doc,documentPath(doc.storage_name));
      const hash=createHash('sha256').update(result.segments.map(item=>`${item.location}\n${item.text}`).join('\n')).digest('hex');
      db.exec('BEGIN IMMEDIATE');
      try{
        const current=db.prepare('SELECT status,deleted_at FROM documents WHERE id=?').get(doc.id);
        if(current && !current.deleted_at && current.status==='extracting'){
          db.prepare('DELETE FROM document_segments WHERE document_id=?').run(doc.id);
          const insert=db.prepare('INSERT INTO document_segments(document_id,segment_index,text,location) VALUES (?,?,?,?)');
          result.segments.forEach((segment,index)=>insert.run(doc.id,index,segment.text,segment.location));
          db.prepare("UPDATE documents SET status='pending_index',content_hash=?,warnings=?,indexed_at=NULL,error=NULL WHERE id=?").run(hash,result.warnings.join('\n') || null,doc.id);jobUpdate(db,doc.id,'pending_index');
        }
        db.exec('COMMIT');
      }catch(error){db.exec('ROLLBACK');throw error;}
    }catch(error){const message=String(error.message).slice(0,1500);const result=db.prepare("UPDATE documents SET status='error',error=? WHERE id=? AND status='extracting' AND deleted_at IS NULL").run(message,doc.id);if(result.changes)jobUpdate(db,doc.id,'error',message);}
    return true;
  }
  db.prepare("UPDATE documents SET status='indexing',error=NULL,retry_at=NULL WHERE id=? AND status='pending_index'").run(doc.id);jobUpdate(db,doc.id,'indexing');
  try{
    const segments=db.prepare('SELECT text,location FROM document_segments WHERE document_id=? ORDER BY segment_index').all(doc.id);
    db.prepare('INSERT OR IGNORE INTO document_collections(document_id,collection) VALUES (?,?)').run(doc.id,vector.documentCollection);
    await vector.indexDocument(doc,segments);
    const result=db.prepare("UPDATE documents SET status='indexed',indexed_at=?,index_model=?,error=NULL WHERE id=? AND status='indexing' AND deleted_at IS NULL AND content_hash=?").run(new Date().toISOString(),vector.model,doc.id,doc.content_hash);
    if(result.changes)jobUpdate(db,doc.id,'completed');
  }catch(error){const message=String(error.message).slice(0,1500);const result=db.prepare("UPDATE documents SET status='pending_index',error=?,retry_at=? WHERE id=? AND status='indexing' AND deleted_at IS NULL").run(message,new Date(Date.now()+30000).toISOString(),doc.id);if(result.changes)jobUpdate(db,doc.id,'pending_index',message);}
  return true;
}
