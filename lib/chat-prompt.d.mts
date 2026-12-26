export const DEFAULT_CHAT_PROMPT:string;
export const MAX_CHAT_PROMPT_LENGTH:number;
export class ChatPromptError extends Error {}
export function getChatPrompt(db:any):string;
export function saveChatPrompt(db:any,value:unknown):string;
export function resetChatPrompt(db:any):string;
