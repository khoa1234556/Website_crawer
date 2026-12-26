'use client';
import { useCallback, useEffect, useState } from 'react';
import Activity from './activity';
import HelpTip from './help-tip';

export default function PromptSettings() {
  const [prompt,setPrompt]=useState('');
  const [savedPrompt,setSavedPrompt]=useState('');
  const [maxLength,setMaxLength]=useState(4000);
  const [ready,setReady]=useState(false);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const [error,setError]=useState('');
  const load=useCallback(async()=>{
    setBusy(true);setError('');
    try {
      const response=await fetch('/api/chat/settings',{cache:'no-store'});const result=await response.json();
      if(!response.ok) throw new Error(result.error || 'Không tải được lời dặn.');
      setPrompt(result.prompt);setSavedPrompt(result.prompt);setMaxLength(result.maxLength);setReady(true);
    } catch(e) {setError(e instanceof Error?e.message:'Không tải được lời dặn.');}
    finally {setBusy(false);}
  },[]);
  useEffect(()=>{const timer=setTimeout(load,0);return ()=>clearTimeout(timer);},[load]);
  async function update(method:'PUT'|'DELETE') {
    setBusy(true);setMessage('');setError('');
    try {
      const response=await fetch('/api/chat/settings',{method,headers:{'Content-Type':'application/json'},...(method==='PUT'?{body:JSON.stringify({prompt})}:{})});
      const result=await response.json();
      if(!response.ok) throw new Error(result.error || 'Không thể lưu lời dặn.');
      setPrompt(result.prompt);setSavedPrompt(result.prompt);setMessage(method==='DELETE'?'Đã khôi phục lời dặn mặc định.':'Đã lưu lời dặn cho các câu hỏi tiếp theo.');
    } catch(e) {setError(e instanceof Error?e.message:'Không thể lưu lời dặn.');}
    finally {setBusy(false);}
  }
  return <details className="prompt-settings"><summary>Chỉnh lời dặn mặc định cho AI</summary>
    {busy && <Activity label="Đang tải hoặc lưu lời dặn…"/>}
    <HelpTip>Lời dặn áp dụng cho mọi model chat và được lưu trên máy. Các quy tắc dùng nguồn và không bịa thông tin vẫn được giữ.</HelpTip>
    <label htmlFor="chat-prompt">Lời dặn về ngôn ngữ và cách trả lời</label>
    <textarea id="chat-prompt" rows={5} value={prompt} maxLength={maxLength} disabled={!ready || busy} onChange={event=>{setPrompt(event.target.value);setMessage('');}} />
    <div className="actions"><button type="button" disabled={!ready || busy || !prompt.trim() || prompt===savedPrompt} onClick={()=>void update('PUT')}>Lưu lời dặn</button><button type="button" disabled={!ready || busy} onClick={()=>void update('DELETE')}>Khôi phục mặc định</button>{!ready && <button type="button" disabled={busy} onClick={()=>void load()}>Thử tải lại</button>}<small>{prompt.length}/{maxLength} ký tự{ready && prompt!==savedPrompt?' · Chưa lưu':''}</small></div>
    {message && <p className="success" role="status">{message}</p>}{error && <p className="error" role="alert">{error}</p>}
  </details>;
}
