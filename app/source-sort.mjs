const collator = new Intl.Collator('vi', { sensitivity:'base', numeric:true });

export function sourceStatus(source) {
  if (source.last_status === 'running') return 'Đang thu thập';
  if (source.paused) return 'Tạm dừng';
  if (source.last_status === 'error') return 'Lỗi';
  if (source.last_status === 'queued') return 'Đang chờ';
  return 'Đã nhập';
}
export function sourceKind(source) {
  return source.kind === 'rss' ? 'RSS / Atom' : source.kind === 'article' ? 'Bài viết' : 'Mẫu';
}
export function sortSources(sources, column, direction='asc') {
  const rows = [...sources];
  if (!column) return rows.sort((a,b)=>b.id-a.id);
  const sign=direction==='desc'?-1:1;
  return rows.sort((a,b)=>{
    let compared=0;
    if (column==='source') compared=collator.compare(a.name,b.name) || collator.compare(a.url,b.url);
    else if (column==='kind') compared=collator.compare(sourceKind(a),sourceKind(b));
    else if (column==='status') compared=collator.compare(sourceStatus(a),sourceStatus(b));
    else if (column==='interval_minutes') compared=(a.interval_minutes??60)-(b.interval_minutes??60);
    else if (column==='last_crawled_at') {
      const first=Date.parse(a.last_crawled_at),second=Date.parse(b.last_crawled_at);
      const firstMissing=!Number.isFinite(first),secondMissing=!Number.isFinite(second);
      if (firstMissing !== secondMissing) return firstMissing ? 1 : -1;
      if (!firstMissing) compared=first-second;
    }
    return compared*sign || b.id-a.id;
  });
}
