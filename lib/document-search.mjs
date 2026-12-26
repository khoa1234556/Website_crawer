import { searchArticles, SearchInputError } from './search.mjs';
import { articleSortColumns, articleSortValue, sortRows } from './table-sort.mjs';

function day(value,label){
  if(value===undefined || value===null || value==='')return null;
  if(typeof value!=='string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))throw new SearchInputError(`${label} không hợp lệ.`);
  const parsed=new Date(`${value}T00:00:00.000Z`);
  if(Number.isNaN(parsed.getTime())||parsed.toISOString().slice(0,10)!==value)throw new SearchInputError(`${label} không hợp lệ.`);
  return value;
}
export async function searchDocuments(db,client,input,{filterLimit=20}={}){
  const query=typeof input.query==='string'?input.query.trim():'';
  const from=day(input.documentFrom,'Ngày tải bắt đầu'),to=day(input.documentTo,'Ngày tải kết thúc');
  if(from && to && from>to)throw new SearchInputError('Ngày tải bắt đầu phải trước hoặc bằng ngày kết thúc.');
  const id=input.documentId;
  if(id!=null && (typeof id!=='string'||!/^[0-9a-f-]{36}$/i.test(id)))throw new SearchInputError('ID tài liệu không hợp lệ.');
  const status=input.indexStatus ?? 'all';
  if(!['all','pending','indexed'].includes(status))throw new SearchInputError('Trạng thái lập chỉ mục không hợp lệ.');
  if(query && status==='pending')throw new SearchInputError('Tìm kiếm AI chỉ áp dụng cho tài liệu đã lập chỉ mục.');
  const conditions=['deleted_at IS NULL'],params=[];
  if(input.entityTerm!==undefined){
    if(typeof input.entityTerm!=='string' || !/^[a-z0-9]{3,100}$/.test(input.entityTerm))throw new SearchInputError('Tên chủ thể không hợp lệ.');
    conditions.push("(instr(lower(filename),?)>0 OR EXISTS (SELECT 1 FROM document_segments s WHERE s.document_id=documents.id AND instr(lower(s.text),?)>0))");params.push(input.entityTerm,input.entityTerm);
  }
  if(id!=null){conditions.push('id=?');params.push(id);}
  if(from){conditions.push('substr(uploaded_at,1,10)>=?');params.push(from);}
  if(to){conditions.push('substr(uploaded_at,1,10)<=?');params.push(to);}
  if(query || status==='indexed'){conditions.push("status='indexed' AND index_model=?");params.push(client.model);}
  else if(status==='pending')conditions.push("status!='indexed'");
  const docs=db.prepare(`SELECT id,filename,file_type,uploaded_at,status,index_model,content_hash FROM documents WHERE ${conditions.join(' AND ')} ORDER BY uploaded_at DESC`).all(...params);
  const byId=new Map(docs.map(doc=>[doc.id,doc]));
  function toResult(doc,text,location,score){return {id:doc.id,entityType:'document',title:doc.filename,url:`/documents/${doc.id}`,published_at:null,first_seen_at:doc.uploaded_at,sources:'Tài liệu tải lên',content:text,content_kind:'document',index_status:doc.status==='indexed'?'indexed':doc.status==='error'?'error':'pending',text,location,score};}
  if(!query){
    const get=db.prepare('SELECT text,location FROM document_segments WHERE document_id=? ORDER BY segment_index LIMIT 1');
    return {mode:'filter',total:docs.length,results:docs.slice(0,filterLimit).map(doc=>{const segment=get.get(doc.id);return toResult(doc,segment?.text?.slice(0,500) ?? '',segment?.location ?? '',undefined);})};
  }
  if(!docs.length)return {mode:'semantic',results:[]};
  const points=await client.searchDocuments(query,100,docs.map(doc=>doc.id));
  const seen=new Set(),results=[];
  for(const point of points){const id=point.payload?.documentId,doc=byId.get(id);if(!doc||seen.has(id)||typeof point.payload?.text!=='string'||point.payload?.contentHash!==doc.content_hash)continue;seen.add(id);results.push(toResult(doc,point.payload.text,point.payload.location ?? '',point.score));if(results.length===20)break;}
  return {mode:'semantic',results};
}
export async function searchUnified(db,client,input){
  if(!input || typeof input!=='object' || Array.isArray(input))throw new SearchInputError('Yêu cầu tìm kiếm không hợp lệ.');
  const kind=input.kind ?? 'all';if(!['all','articles','documents'].includes(kind))throw new SearchInputError('Loại dữ liệu không hợp lệ.');
  if(input.query!==undefined && typeof input.query!=='string')throw new SearchInputError('Câu tìm kiếm không hợp lệ.');
  const query=(input.query ?? '').trim();if(query.length>1000)throw new SearchInputError('Câu tìm kiếm không được dài quá 1000 ký tự.');
  const page=input.page ?? 1;
  if(!Number.isSafeInteger(page) || page<1 || page>10000)throw new SearchInputError('Trang không hợp lệ.');
  const sort=input.sort ?? null;
  if(sort!==null && (!sort || typeof sort!=='object' || !articleSortColumns.includes(sort.column) || !['asc','desc'].includes(sort.direction)))throw new SearchInputError('Thứ tự sắp xếp không hợp lệ.');
  const filterLimit=sort && !query ? Infinity : page*20;
  let embedding;
  const vector=()=>embedding ??=client.embedQuery(query);
  const shared={...client,search:async(q,limit,ids)=>client.search(q,limit,ids,await vector()),searchDocuments:async(q,limit,ids)=>client.searchDocuments(q,limit,ids,await vector())};
  const articles=kind==='documents'?{results:[],total:0}:await searchArticles(db,shared,input,{filterLimit});
  const docs=(kind==='articles'||input.sourceId!=null||input.requireBitcoin===true)?{results:[],total:0}:await searchDocuments(db,shared,input,{filterLimit});
  let results=[...articles.results.map(item=>({...item,entityType:'article'})),...docs.results];
  if(sort && !query)results=sortRows(results,item=>articleSortValue(item,sort.column),sort.direction);
  else if(query)results.sort((a,b)=>(b.score ?? -Infinity)-(a.score ?? -Infinity));
  else results.sort((a,b)=>String(b.first_seen_at).localeCompare(String(a.first_seen_at)));
  return query?{mode:'semantic',results:results.slice(0,20)}:{mode:'filter',total:(articles.total ?? 0)+(docs.total ?? 0),results:results.slice((page-1)*20,page*20),page};
}
