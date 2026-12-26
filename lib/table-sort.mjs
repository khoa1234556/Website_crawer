const collator=new Intl.Collator('vi',{sensitivity:'base',numeric:true});
export function sortRows(rows, getValue, direction='asc') {
  const sign=direction==='desc'?-1:1;
  return [...rows].sort((a,b)=>{
    const x=getValue(a),y=getValue(b);
    const missingX=x===null || x===undefined || x==='';
    const missingY=y===null || y===undefined || y==='';
    if(missingX || missingY)return missingX===missingY?0:missingX?1:-1;
    return (typeof x==='number' && typeof y==='number'?x-y:collator.compare(String(x),String(y)))*sign;
  });
}
export const articleSortColumns=['title','sources','published_at','first_seen_at','text','content_kind','index_status'];
export function articleSortValue(article,column){
  if(column==='text')return article.text ?? article.content;
  if(column==='content_kind')return ({document:'Tài liệu',summary:'Tóm tắt',full:'Toàn văn'})[article.content_kind] ?? 'Chưa rõ';
  if(column==='index_status')return ({indexed:'Đã lập chỉ mục',pending:'Đang chờ',error:'Lỗi xử lý'})[article.index_status] ?? article.index_status;
  return article[column];
}
