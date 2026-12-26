export class SearchInputError extends Error {}

function checkedDate(value, label) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new SearchInputError(`${label} không hợp lệ.`);
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0,10) !== value) throw new SearchInputError(`${label} không hợp lệ.`);
  return value;
}

export async function searchArticles(db, client, input, {filterLimit=20}={}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new SearchInputError('Yêu cầu tìm kiếm không hợp lệ.');
  if (input.query !== undefined && typeof input.query !== 'string') throw new SearchInputError('Câu tìm kiếm không hợp lệ.');
  const query = (input.query ?? '').trim();
  if (query.length > 1000) throw new SearchInputError('Câu tìm kiếm không được dài quá 1000 ký tự.');
  const from = checkedDate(input.from, 'Ngày bắt đầu');
  const to = checkedDate(input.to, 'Ngày kết thúc');
  if (from && to && from > to) throw new SearchInputError('Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.');
  const sourceId = input.sourceId;
  if (sourceId !== undefined && sourceId !== null && (!Number.isSafeInteger(sourceId) || sourceId <= 0)) throw new SearchInputError('Nguồn tin không hợp lệ.');
  const status = input.indexStatus ?? 'all';
  if (!['all','pending','indexed'].includes(status)) throw new SearchInputError('Trạng thái lập chỉ mục không hợp lệ.');
  if (query && status === 'pending') throw new SearchInputError('Tìm kiếm AI chỉ áp dụng cho bài đã lập chỉ mục.');

  const clauses = [], params = [];
  if(input.entityTerm!==undefined){
    if(typeof input.entityTerm!=='string' || !/^[a-z0-9]{3,100}$/.test(input.entityTerm))throw new SearchInputError('Tên chủ thể không hợp lệ.');
    clauses.push("instr(lower(a.title || ' ' || a.content),?)>0");params.push(input.entityTerm);
  }
  const offset=input.dateOffsetMinutes;
  if(offset !== undefined && (!Number.isInteger(offset) || offset < -840 || offset > 840)) throw new SearchInputError('Múi giờ không hợp lệ.');
  const dateExpression=offset === undefined ? 'substr(a.published_at,1,10)' : 'date(a.published_at, ?)';
  const dateModifier=offset === undefined ? null : `${offset>=0?'+':''}${offset} minutes`;
  if (input.requireBitcoin === true) clauses.push("(instr(lower(a.title || ' ' || a.content),'bitcoin')>0 OR instr(lower(a.title || ' ' || a.content),'btc')>0)");
  if (sourceId != null) { clauses.push('EXISTS (SELECT 1 FROM article_sources AS link WHERE link.article_id=a.id AND link.source_id=?)'); params.push(sourceId); }
  if (from) { clauses.push(`${dateExpression}>=?`); if(dateModifier!==null) params.push(dateModifier); params.push(from); }
  if (to) { clauses.push(`${dateExpression}<=?`); if(dateModifier!==null) params.push(dateModifier); params.push(to); }
  if (query || status !== 'all') { clauses.push('a.index_status=?'); params.push(query ? 'indexed' : status); }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const articles = db.prepare(`SELECT a.id,a.title,a.url,a.published_at,a.first_seen_at,a.content,a.content_kind,a.index_status,
    COALESCE((SELECT group_concat(s.name, ', ') FROM article_sources AS links JOIN sources AS s ON s.id=links.source_id WHERE links.article_id=a.id),'Nguồn đã xóa') AS sources
    FROM articles AS a ${where} ORDER BY a.first_seen_at DESC,a.id DESC`).all(...params);
  if (!query) return {mode:'filter',total:articles.length,results:articles.slice(0,filterLimit).map(article=>({...article,text:article.content.slice(0,500)}))};
  if (!articles.length) return {mode:'semantic',results:[]};
  const current = db.prepare("SELECT value FROM settings WHERE key='embedding_model'").get();
  if (current?.value !== client.model) throw new Error('Worker chưa lập chỉ mục cho model hiện tại.');
  const byId = new Map(articles.map(article=>[article.id,article]));
  const points = await client.search(query,100,articles.map(article=>article.id));
  const seen = new Set(), results = [];
  for (const point of points) {
    const id=point.payload?.articleId;
    const article=byId.get(id);
    if (!article || seen.has(id) || typeof point.payload?.text !== 'string') continue;
    seen.add(id);
    results.push({...article,text:point.payload.text,score:point.score});
    if (results.length===20) break;
  }
  return {mode:'semantic',results};
}
