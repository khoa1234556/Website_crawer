import { db } from '../../../lib/db.mjs';
import { createVectorClient } from '../../../lib/vector.mjs';
import { answerQuestion, defaultChatModel, listChatModels } from '../../../lib/chat.mjs';
import { SearchInputError } from '../../../lib/search.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export async function GET() {
  try { return Response.json({models:await listChatModels(),defaultModel:defaultChatModel(db)}); }
  catch(error) { return Response.json({error:String(error).replace(/^Error: /,'')},{status:503}); }
}
export async function POST(request:Request) {
  let input:unknown;
  try { input=await request.json(); } catch { return Response.json({error:'Dữ liệu JSON không hợp lệ.'},{status:400}); }
  try { return Response.json(await answerQuestion({db,vectorClient:createVectorClient(),input})); }
  catch(error) {
    const message=String(error).replace(/^Error: /,'');
    return Response.json({error:message},{status:error instanceof SearchInputError ? 400 : 503});
  }
}
