export function loadChatHistory(storage,key){
 try{
  const value=JSON.parse(storage.getItem(key) ?? '[]');
  return Array.isArray(value)?value.filter(item=>item && typeof item.id==='string' && typeof item.title==='string' && Number.isFinite(item.updatedAt) && Array.isArray(item.messages) && item.messages.every(message=>message && ['user','assistant'].includes(message.role) && typeof message.text==='string')).slice(0,50):[];
 }catch{return [];}
}
export function saveChatHistory(storage,key,conversations){storage.setItem(key,JSON.stringify(conversations));}
export function updateChatHistory(conversations,id,messages,now=Date.now()){
 const first=messages.find(item=>item.role==='user');
 if(!first)return conversations;
 const item={id,title:first.text.replace(/\s+/g,' ').trim().slice(0,80),updatedAt:now,messages};
 return [item,...conversations.filter(entry=>entry.id!==id)].slice(0,50);
}
export function removeChatHistory(conversations,id){return conversations.filter(item=>item.id!==id);}
