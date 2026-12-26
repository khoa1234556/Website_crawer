import { db } from '../../../lib/db.mjs';
import { createVectorClient } from '../../../lib/vector.mjs';
import { readTrending } from '../../../lib/trending.mjs';

export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(request:Request){
 const window=new URL(request.url).searchParams.get('window') ?? 'week';
 if(!['hour','day','3days','week','month'].includes(window))return Response.json({error:'Khoảng thời gian không hợp lệ.'},{status:400});
 try{return Response.json(await readTrending(db,createVectorClient(),{window}));}
 catch(error){return Response.json({error:error instanceof Error?error.message:'Không thể thống kê Trending.'},{status:503});}
}
