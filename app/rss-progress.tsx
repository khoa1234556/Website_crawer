'use client';
import Link from 'next/link';
import Activity from './activity';
import HelpTip from './help-tip';
import TableDate from './table-date';
import { Pagination,useTablePage } from './table-pagination';
import { SortHeader,useTableSort } from './table-sort';

type Item={url:string;status:string;first_attempted:number;error:string|null;next_attempt_at:string|null;article_id:number|null;title:string|null;index_status:string|null};
export type RssProgress={legacy:boolean;total:number;attempted:number;done:number;skipped:number;skippedOld:number;retry:number;running:number;failed:number;pending:number;items:Item[]};
const labels:Record<string,string>={pending:'Đang chờ',running:'Đang lấy bài',retry:'Chờ thử lại',error:'Lỗi',done:'Đã lấy bài',skipped:'Đã có bài, bỏ qua',skipped_old:'Bỏ qua vì bài cũ'};
function safeUrl(url:string){try{const u=new URL(url);return ['http:','https:'].includes(u.protocol) && !u.username && !u.password?u.href:null;}catch{return null;}}
export default function RssProgressView({progress,status,feedLoaded,sourceKind='rss'}:{progress:RssProgress;status:string;feedLoaded:boolean;sourceKind?:string}){
 const sorting=useTableSort(progress.items,(item,column)=>column==='status'?(labels[item.status] ?? item.status):item[column as keyof Item]);
 const page=useTablePage(sorting.rows);
 function sort(column:string){sorting.change(column);page.setPage(1);}
 const active=status==='running' || progress.running>0;
 return <section className="rss-progress"><h2>Tiến trình các liên kết</h2>
  {progress.legacy && (feedLoaded || !['queued','running'].includes(status)) && <HelpTip>Đây là lượt cũ; danh sách hàng đợi còn lại có thể không đầy đủ.</HelpTip>}
  {progress.total>0?<><Activity label={`${progress.attempted} / ${progress.total} liên kết đã xử lý · ${progress.done} hoàn tất · ${progress.skipped} đã có · ${progress.skippedOld} bài cũ · ${progress.retry} chờ thử lại · ${progress.failed} lỗi`} value={progress.attempted} total={progress.total} active={active}/>{sourceKind!=='article' && <HelpTip>Liên kết đã có toàn văn hoặc quá cũ được tính là đã xử lý. Danh sách có thể gồm liên kết còn chờ từ lượt trước.</HelpTip>}</>:active?<Activity label="Đang tìm liên kết cần xử lý…"/>:<p>Chưa có liên kết được lưu cho lượt này.</p>}
  {progress.failed>0 && sourceKind!=='article' && <p><small>Liên kết lỗi trong lượt lấy toàn văn thủ công cần được chạy lại thủ công; nếu nguồn giới hạn truy cập, hãy đợi đến thời điểm cho phép.</small></p>}
  {progress.total>0 && <><div className="records-table-wrap" role="region" aria-label="Danh sách liên kết" tabIndex={0}><table className="records-table rss-items-table"><caption className="sr-only">Trạng thái từng liên kết của lượt thu thập</caption><thead><tr>{[['url','URL bài viết'],['status','Trạng thái'],['next_attempt_at','Thử lại lúc'],['error','Thông báo']].map(([column,label])=><SortHeader key={column} column={column} label={label} sort={sorting.sort} onSort={sort}/>) }<th scope="col">Bài đã lưu</th></tr></thead><tbody>{page.rows.map(item=><tr key={item.url}><td><span className="table-clamp" title={item.url}>{safeUrl(item.url)?<a href={safeUrl(item.url)!} target="_blank" rel="noreferrer">{item.url}</a>:item.url}</span></td><td>{item.status==='running'?<Activity compact label={labels.running}/>:item.status==='pending' && !['queued','running'].includes(status)?'Chưa xử lý':item.status==='done' && sourceKind==='article'?'Hoàn tất':labels[item.status] ?? item.status}</td><td><TableDate value={item.next_attempt_at}/></td><td>{item.error?<details><summary className="table-clamp">{item.error}</summary><p className="detail-content error">{item.error}</p></details>:'—'}</td><td>{item.article_id?<><Link href={`/detail/article/${item.article_id}`}>Xem bài</Link><small className="rss-index-status">{item.index_status==='indexed'?'Đã lập chỉ mục':item.index_status==='pending'?'Chờ lập chỉ mục':item.index_status}</small></>:'—'}</td></tr>)}</tbody></table></div><Pagination page={page.page} pages={page.pages} total={sorting.rows.length} onPage={page.setPage}/></>}
 </section>;
}
