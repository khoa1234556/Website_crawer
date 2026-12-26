import { db } from '../../../../lib/db.mjs';
import { ChatPromptError, DEFAULT_CHAT_PROMPT, MAX_CHAT_PROMPT_LENGTH, getChatPrompt, saveChatPrompt, resetChatPrompt } from '../../../../lib/chat-prompt.mjs';

export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET() {
  try { return Response.json({prompt:getChatPrompt(db),defaultPrompt:DEFAULT_CHAT_PROMPT,maxLength:MAX_CHAT_PROMPT_LENGTH}); }
  catch { return Response.json({error:'Không thể đọc lời dặn mặc định.'},{status:500}); }
}
export async function PUT(request:Request) {
  let body:unknown;
  try {body=await request.json();} catch {return Response.json({error:'Dữ liệu JSON không hợp lệ.'},{status:400});}
  try {
    const value=body && typeof body==='object' && 'prompt' in body ? body.prompt : undefined;
    return Response.json({prompt:saveChatPrompt(db,value)});
  } catch(error) {return Response.json({error:error instanceof ChatPromptError ? error.message : 'Không thể lưu lời dặn.'},{status:error instanceof ChatPromptError?400:500});}
}
export async function DELETE() {
  try {return Response.json({prompt:resetChatPrompt(db)});}
  catch {return Response.json({error:'Không thể khôi phục lời dặn mặc định.'},{status:500});}
}
