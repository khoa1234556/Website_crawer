'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Pagination, useTablePage } from './table-pagination';
import TableDate from './table-date';
import { SortHeader, useTableSort } from './table-sort';
import Activity from './activity';
import HelpTip from './help-tip';

type Article={id:number;title:string;url:string;eventAt:string;sources:string;dateFallback:boolean};
type Group={title:string;topic:string;count:number;sourceCount:number;latest:string;articles:Article[]};
type Result={from:string;to:string;total:number;grouped:number;unavailable:number;groups:Group[]};
const windows=[['hour','1 giờ'],['day','1 ngày'],['3days','3 ngày'],['week','1 tuần'],['month','1 tháng']];

export default function TrendingView(){
 const [window,setWindow]=useState('week'),[data,setData]=useState<Result|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(true),[topic,setTopic]=useState('all'),[expanded,setExpanded]=useState<number|null>(null);
 const [noticeDismissed,setNoticeDismissed]=useState(false);
 const requestId=useRef(0);
 const load=useCallback(async(signal?:AbortSignal)=>{
  const id=++requestId.current;
  setLoading(true);setError('');
  try{const response=await fetch(`/api/trending?window=${window}`,{cache:'no-store',signal});const body=await response.json();if(!response.ok)throw new Error(body.error || 'Không thể tải thống kê.');if(id===requestId.current)setData(body);}
  catch(e){if(signal?.aborted || id!==requestId.current)return;setData(null);setError(e instanceof Error?e.message:'Không thể tải thống kê.');}
  finally{if(!signal?.aborted && id===requestId.current)setLoading(false);}
 },[window]);
 useEffect(()=>{const controller=new AbortController();const timer=setTimeout(()=>void load(controller.signal),0);return()=>{clearTimeout(timer);controller.abort();};},[load]);
 const topics=useMemo(()=>{const counts=new Map<string,number>();for(const group of data?.groups ?? [])counts.set(group.topic,(counts.get(group.topic) ?? 0)+group.count);return [...counts].sort((a,b)=>b[1]-a[1]);},[data]);
 const groups=useMemo(()=>topic==='all'?data?.groups ?? []:(data?.groups ?? []).filter(group=>group.topic===topic),[data,topic]);
 const sorting=useTableSort(groups,(group,column)=>group[column as 'title'|'topic'|'count'|'sourceCount'|'latest']);
 const pagination=useTablePage(sorting.rows);
 function sortColumn(column:string){sorting.change(column);setExpanded(null);pagination.setPage(1);}
 function chooseWindow(value:string){setWindow(value);setTopic('all');setExpanded(null);setNoticeDismissed(false);pagination.setPage(1);}
 return <section className="trending-view"><div className="page-title"><div><p className="eyebrow">THỐNG KÊ NGUỒN TIN</p><h2>Trending</h2><HelpTip>Nhóm những bài viết có nội dung gần nhau trong các nguồn đã thu thập.</HelpTip></div><button type="button" disabled={loading} onClick={()=>void load()}>Làm mới</button></div>
  <div className="trending-period-row"><div className="trending-periods" role="group" aria-label="Khoảng thời gian">{windows.map(([value,label])=><button key={value} type="button" aria-pressed={window===value} className={window===value?'active':undefined} onClick={()=>chooseWindow(value)}>{label}</button>)}</div>
  <HelpTip>Khoảng thời gian tính lùi từ hiện tại theo ngày đăng; 1 tháng tương đương 30 ngày. Bài thiếu ngày đăng dùng ngày phát hiện. Số bài cho biết mức độ xuất hiện trong nguồn đã thu thập, không phải lượt đọc hay mức quan tâm của người dùng.</HelpTip></div>
  {loading && <Activity label="Đang nhóm bài viết theo ngữ nghĩa…"/>}{error && <p className="error" role="alert">{error}</p>}
  {!loading && data && <><div className="trending-stats"><div><strong>{data.total}</strong><span>Bài trong khoảng thời gian</span></div><div><strong>{data.groups.length}</strong><span>Nhóm chủ đề</span></div><div><strong>{data.unavailable}</strong><span>Chưa đủ vector để nhóm</span></div></div>
   {data.unavailable>0 && !noticeDismissed && <div className="notice trending-notice"><div><strong>{data.unavailable} bài chưa được nhóm</strong><p>Bài đang chờ lập chỉ mục hoặc chưa có vector phù hợp. Số liệu Trending hiện chưa bao gồm các bài này.</p><details><summary>Cách kiểm tra</summary><ol><li>Đảm bảo Ollama và Qdrant đang chạy. Nếu ứng dụng chưa chạy, dùng <code>npm run dev</code>; lệnh này đã chạy kèm worker.</li><li>Chờ worker xử lý, xem lỗi lập chỉ mục trong cửa sổ chạy ứng dụng, rồi bấm Làm mới.</li><li>Nếu bài đã lập chỉ mục nhưng vẫn thiếu vector, cần kiểm tra dữ liệu Qdrant và lập chỉ mục lại bài đó.</li></ol></details></div><button type="button" onClick={()=>setNoticeDismissed(true)}>Ẩn thông báo</button></div>}
   <div className="trending-filter"><div className="trending-filter-heading"><label>Chủ đề <select value={topic} onChange={event=>{setTopic(event.target.value);setExpanded(null);pagination.setPage(1);}}><option value="all">Tất cả chủ đề</option>{topics.map(([name,count])=><option key={name} value={name}>{name} · {count} bài</option>)}</select></label><HelpTip>Chủ đề được ước tính từ từ khóa lặp lại trong tiêu đề; các bài được nhóm bằng embedding nên kết quả có thể chưa chính xác.</HelpTip></div><div className="trending-fields">{topics.slice(0,5).map(([name,count])=><button type="button" key={name} aria-pressed={topic===name} className={topic===name?'active':undefined} onClick={()=>{setTopic(name);setExpanded(null);pagination.setPage(1);}}>{name} · {count} bài</button>)}</div></div>
   {groups.length===0?<p>Chưa có bài đã lập chỉ mục phù hợp trong khoảng thời gian này.</p>:<><div className="records-table-wrap" role="region" aria-label="Chủ đề đang xuất hiện" tabIndex={0}><table className="records-table trending-table"><caption className="sr-only">Các nhóm chủ đề theo số lượng bài viết</caption><thead><tr>{[['title','Tiêu đề đại diện'],['topic','Chủ đề'],['count','Số bài'],['sourceCount','Số nguồn'],['latest','Bài mới nhất']].map(([column,label])=><SortHeader key={column} column={column} label={label} sort={sorting.sort} onSort={sortColumn}/>)}<th scope="col">Chi tiết</th></tr></thead><tbody>{pagination.rows.map(group=>{const key=group.articles[0].id;return <TrendingRows key={key} group={group} open={expanded===key} toggle={()=>setExpanded(expanded===key?null:key)}/>;})}</tbody></table></div><Pagination page={pagination.page} pages={pagination.pages} total={groups.length} onPage={page=>{setExpanded(null);pagination.setPage(page);}}/></>}
  </>}
 </section>;
}
function TrendingRows({group,open,toggle}:{group:Group;open:boolean;toggle:()=>void}){
 return <><tr><td><span className="table-clamp" title={group.title}>{group.title}</span></td><td>{group.topic}</td><td>{group.count}</td><td>{group.sourceCount}</td><td><TableDate value={group.latest} inline/></td><td><button type="button" aria-expanded={open} onClick={toggle}>{open?'Thu gọn':'Xem bài'}</button></td></tr>{open && <tr><td colSpan={6}><ul className="trending-articles">{group.articles.map(article=><li key={article.id}><Link href={`/detail/article/${article.id}`}>{article.title}</Link> · {article.sources} · <TableDate value={article.eventAt} inline/> {article.dateFallback && <small>(ngày phát hiện)</small>} · <a href={article.url} target="_blank" rel="noreferrer">Bài gốc ↗</a></li>)}</ul></td></tr>}</>;
}
