export const DEFAULT_CHAT_PROMPT = 'Luôn trả lời bằng tiếng Việt tự nhiên, kể cả khi nguồn là tiếng Anh. Trả lời trực tiếp, ngắn gọn, ưu tiên tối đa 120 từ trừ khi người dùng yêu cầu chi tiết. Chỉ nêu các ý cần thiết; dùng gạch đầu dòng nếu giúp dễ đọc. Không nhắc lại câu hỏi, không mở đầu dài dòng.';
export const MAX_CHAT_PROMPT_LENGTH = 4000;
const KEY = 'chat_style_prompt';

export class ChatPromptError extends Error {}
export function getChatPrompt(db) {
  const row=db.prepare('SELECT value FROM settings WHERE key=?').get(KEY);
  return typeof row?.value==='string' && row.value.trim() ? row.value : DEFAULT_CHAT_PROMPT;
}
export function saveChatPrompt(db, value) {
  if(typeof value!=='string' || !value.trim()) throw new ChatPromptError('Lời dặn không được để trống.');
  if(value.length>MAX_CHAT_PROMPT_LENGTH) throw new ChatPromptError(`Lời dặn không được dài quá ${MAX_CHAT_PROMPT_LENGTH} ký tự.`);
  const prompt=value.trim();
  db.prepare('INSERT INTO settings(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(KEY,prompt);
  return prompt;
}
export function resetChatPrompt(db) {
  db.prepare('DELETE FROM settings WHERE key=?').run(KEY);
  return DEFAULT_CHAT_PROMPT;
}
