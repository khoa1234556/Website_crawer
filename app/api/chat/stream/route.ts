import { db } from '../../../../lib/db.mjs';
import { createVectorClient } from '../../../../lib/vector.mjs';
import { streamAnswer } from '../../../../lib/chat.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export async function POST(request:Request) {
  let input:unknown;
  try { input=await request.json(); } catch { return Response.json({error:'Dữ liệu JSON không hợp lệ.'},{status:400}); }
  const abort=new AbortController(),encoder=new TextEncoder();
  const onAbort=()=>abort.abort();
  request.signal.addEventListener('abort',onAbort,{once:true});
  const stream=new ReadableStream({
    start(controller) {
      const emit=(event:unknown)=>{if(!abort.signal.aborted) controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));};
      void (async()=>{
        try { await streamAnswer({db,vectorClient:createVectorClient(),input,signal:abort.signal,emit}); }
        catch(error) { if(!abort.signal.aborted) emit({type:'error',message:String(error).replace(/^Error: /,'')}); }
        finally {request.signal.removeEventListener('abort',onAbort);if(!abort.signal.aborted) controller.close();}
      })();
    },
    cancel() {abort.abort();request.signal.removeEventListener('abort',onAbort);},
  });
  return new Response(stream,{headers:{'Content-Type':'application/x-ndjson; charset=utf-8','Cache-Control':'no-store, no-transform','X-Accel-Buffering':'no'}});
}
