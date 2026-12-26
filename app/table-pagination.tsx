'use client';
import { useState } from 'react';

export const PAGE_SIZE = 20;
export function useTablePage<T>(rows:T[]) {
  const [page,setPage]=useState(1);
  const pages=Math.max(1,Math.ceil(rows.length/PAGE_SIZE));
  const current=Math.min(page,pages);
  return {page:current,pages,rows:rows.slice((current-1)*PAGE_SIZE,current*PAGE_SIZE),setPage};
}
export function Pagination({page,pages,total,onPage}:{page:number;pages:number;total:number;onPage:(page:number)=>void}) {
  const first=Math.max(1,Math.min(page-2,pages-4));
  const pageNumbers=Array.from({length:Math.min(5,pages)},(_,index)=>first+index);
  return <nav className="table-pagination" aria-label="Phân trang">
    <span aria-live="polite">{total ? `${(page-1)*PAGE_SIZE+1}–${Math.min(page*PAGE_SIZE,total)} / ${total}` : '0 kết quả'} · Trang {page} / {pages}</span>
    <div className="pagination-controls">
      <button type="button" disabled={page<=1} onClick={()=>onPage(1)}>Trang đầu</button>
      <button type="button" disabled={page<=1} onClick={()=>onPage(page-1)}>← Trang trước</button>
      {pageNumbers.map(number=><button type="button" key={number} className={number===page?'current-page':undefined} aria-label={`Trang ${number}`} aria-current={number===page?'page':undefined} onClick={()=>onPage(number)}>{number}</button>)}
      <button type="button" disabled={page>=pages} onClick={()=>onPage(page+1)}>Trang tiếp →</button>
      <button type="button" disabled={page>=pages} onClick={()=>onPage(pages)}>Trang cuối</button>
    </div>
  </nav>;
}
