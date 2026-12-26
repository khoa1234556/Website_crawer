import { db } from '../../../lib/db.mjs';
import { createVectorClient } from '../../../lib/vector.mjs';
import { SearchInputError } from '../../../lib/search.mjs';
import { searchUnified } from '../../../lib/document-search.mjs';

export const runtime = 'nodejs';
export async function POST(request: Request) {
  try {
    let body: unknown;
    try { body = await request.json(); } catch { return Response.json({error:'Dữ liệu JSON không hợp lệ.'},{status:400}); }
    return Response.json(await searchUnified(db,createVectorClient(),body));
  } catch (error) {
    if (error instanceof SearchInputError) return Response.json({error:error.message},{status:400});
    return Response.json({error:`Không thể tìm kiếm: ${String(error)}`},{status:503});
  }
}
