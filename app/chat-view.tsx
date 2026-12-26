"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Activity from './activity';
import HelpTip from './help-tip';
import { CHAT_MODELS, availableChatModels } from './chat-models';
import { loadChatHistory,saveChatHistory,updateChatHistory,removeChatHistory } from '../lib/chat-history.mjs';

type Source = { id: number; name: string; url: string };
type Reference = {
  number: number;
  id: number | string;
  title: string;
  url: string;
  publishedAt: string | null;
  source: string;
  contentKind: string;
  excerpt: string;
  truncated?: boolean;
  location?: string;
};
type Message = {
  role: "user" | "assistant";
  text: string;
  sources?: Reference[];
  model?: string;
};
type Conversation = {id:string;title:string;updatedAt:number;messages:Message[]};
const newConversationId=()=>`${Date.now()}-${Math.random().toString(36).slice(2)}`;

export default function ChatView({
  sources,
  articleId,
  documentId,
  headerTarget,
}: {
  sources: Source[];
  articleId?: number;
  documentId?: string;
  headerTarget?: HTMLElement | null;
}) {
  const [models, setModels] = useState<string[]>([]);
  const [model, setModel] = useState("");
  const [defaultModel, setDefaultModel] = useState("qwen3:0.6b");
  const [message, setMessage] = useState(
    articleId
      ? "Hãy tóm tắt bài viết, nhận xét và đánh giá ngắn gọn dựa trên nội dung bài."
      : documentId
        ? "Hãy tóm tắt nội dung chính của tài liệu."
        : "",
  );
  const [kind, setKind] = useState("all");
  const [documentFrom, setDocumentFrom] = useState("");
  const [documentTo, setDocumentTo] = useState("");
  const [sourceId, setSourceId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [conversations,setConversations]=useState<Conversation[]>([]);
  const [conversationId,setConversationId]=useState('');
  const [historyReady,setHistoryReady]=useState(false);
  const [historyError,setHistoryError]=useState('');
  const conversationsRef=useRef<Conversation[]>([]);
  const loadedHistoryKey=useRef('');
  const historyKey=`market-chat-history-v1:${articleId ? `article:${articleId}` : documentId ? `document:${documentId}` : 'general'}`;
  const [error, setError] = useState("");
  const [modelsError, setModelsError] = useState("");
  const [modelsLoading, setModelsLoading] = useState(false);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState("");
  const [seconds, setSeconds] = useState(0);
  const [draft, setDraft] = useState<Message | null>(null);
  const controllerRef = useRef<AbortController | null>(null);
  const messagesRef=useRef<HTMLDivElement|null>(null);
  const composerRef=useRef<HTMLTextAreaElement|null>(null);
  const optionsRef=useRef<HTMLDetailsElement|null>(null);
  useEffect(()=>{
    loadedHistoryKey.current='';
    const timer=setTimeout(()=>{
      let saved:Conversation[]=[];
      try{saved=loadChatHistory(window.localStorage,historyKey) as Conversation[];}catch{setHistoryError('Không thể đọc lịch sử trên trình duyệt.');}
      conversationsRef.current=saved;
      loadedHistoryKey.current=historyKey;
      setConversations(saved);
      setConversationId(newConversationId());
      setMessages([]);
      setHistoryReady(true);
    },0);
    return ()=>clearTimeout(timer);
  },[historyKey]);
  useEffect(()=>{
    if(!historyReady || loadedHistoryKey.current!==historyKey || !conversationId || !messages.length)return;
    if(!messages.some(item=>item.role==='user'))return;
    const next=updateChatHistory(conversationsRef.current,conversationId,messages) as Conversation[];
    conversationsRef.current=next;
    let writeError='';
    try{saveChatHistory(localStorage,historyKey,next);}catch{writeError='Không thể lưu lịch sử trên trình duyệt.';}
    const timer=setTimeout(()=>{setConversations(next);setHistoryError(writeError);},0);
    return ()=>clearTimeout(timer);
  },[conversationId,historyKey,historyReady,messages]);
  function startConversation(){setConversationId(newConversationId());setMessages([]);setDraft(null);setError('');if(optionsRef.current)optionsRef.current.open=false;}
  function selectConversation(item:Conversation){setConversationId(item.id);setMessages(item.messages);setDraft(null);setError('');if(optionsRef.current)optionsRef.current.open=false;}
  function deleteConversation(id:string){
    const next=removeChatHistory(conversationsRef.current,id) as Conversation[];
    conversationsRef.current=next;setConversations(next);
    try{saveChatHistory(localStorage,historyKey,next);setHistoryError('');}catch{setHistoryError('Không thể cập nhật lịch sử trên trình duyệt.');}
    if(id===conversationId)startConversation();
  }
  const loadModels = useCallback(async () => {
    setModelsLoading(true);
    try {
      const response = await fetch("/api/chat", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error || "Không tải được danh sách model.");
      const available = availableChatModels(data.models);
      const preferred = CHAT_MODELS.includes(data.defaultModel) ? data.defaultModel : CHAT_MODELS[0];
      setModels(available);
      setDefaultModel(preferred);
      setModel((previous) =>
        available.includes(previous)
          ? previous
          : available.includes(preferred)
            ? preferred
            : available[0] || "",
      );
      setModelsError("");
    } catch (e) {
      setModelsError(
        e instanceof Error ? e.message : "Không thể kết nối Ollama.",
      );
    } finally { setModelsLoading(false); }
  }, []);
  useEffect(() => {
    const timer = setTimeout(loadModels, 0);
    return () => clearTimeout(timer);
  }, [loadModels]);
  useEffect(() => {
    function change(event: Event) { const name=(event as CustomEvent<string>).detail; if (CHAT_MODELS.includes(name)) { setDefaultModel(name); setModel(name); } }
    window.addEventListener('market-chat-model',change);
    return () => window.removeEventListener('market-chat-model',change);
  }, []);
  useEffect(() => {
    if (!loading) return;
    const timer = setInterval(() => setSeconds((value) => value + 1), 1000);
    return () => clearInterval(timer);
  }, [loading]);
  useEffect(() => () => controllerRef.current?.abort(), []);
  useEffect(()=>{
    const element=messagesRef.current;
    if(element && element.scrollHeight-element.scrollTop-element.clientHeight<180)element.scrollTop=element.scrollHeight;
  },[messages,draft]);
  useEffect(()=>{
    const element=composerRef.current;
    if(element){element.style.height='auto';element.style.height=`${Math.min(element.scrollHeight,140)}px`;}
  },[message]);
  async function send(event: React.FormEvent) {
    event.preventDefault();
    const question = message.trim();
    if (!question || !model || loading || !historyReady) return;
    const history = messages
      .filter((item) => item.role === "user")
      .slice(-4)
      .map((item) => item.text);
    const conversation = messages.slice(-4).map(item=>({role:item.role,text:item.text.slice(0,1000)}));
    setMessages((previous) => [...previous, { role: "user", text: question }]);
    setMessage("");
    setError("");
    setLoading(true);
    setSeconds(0);
    setProgress("Đang kết nối…");
    setDraft(null);
    const controller = new AbortController();
    controllerRef.current = controller;
    let currentText = "",
      currentSources: Reference[] = [],
      completed = false;
    try {
      const now = new Date();
      const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
      const response = await fetch("/api/chat/stream", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question,
          model,
          history,
          conversation,
          articleId: articleId ?? null,
          documentId: documentId ?? null,
          kind,
          sourceId: sourceId ? Number(sourceId) : null,
          from,
          to,
          documentFrom,
          documentTo,
          today,
          timezoneOffsetMinutes: -now.getTimezoneOffset(),
        }),
        signal: controller.signal,
      });
      if (!response.ok || !response.body)
        throw new Error("Không thể kết nối với dịch vụ chat.");
      const reader = response.body.getReader(),
        decoder = new TextDecoder();
      let buffer = "";
      const handle = (line: string) => {
        if (!line.trim()) return;
        const event = JSON.parse(line);
        if (event.type === "error")
          throw new Error(event.message || "Không thể trả lời.");
        if (event.type === "status") setProgress(event.message);
        if (event.type === "sources") {
          currentSources = event.sources;
          setDraft({
            role: "assistant",
            text: currentText,
            sources: currentSources,
            model,
          });
        }
        if (event.type === "delta") {
          currentText += event.text;
          setProgress("AI đang viết câu trả lời…");
          setDraft({
            role: "assistant",
            text: currentText,
            sources: currentSources,
            model,
          });
        }
        if (event.type === "done") {
          completed = true;
          currentText = event.answer;
          currentSources = event.sources;
          setMessages((previous) => [
            ...previous,
            {
              role: "assistant",
              text:
                event.answer +
                (event.truncated
                  ? "\n\n(Câu trả lời đã đạt giới hạn độ dài.)"
                  : ""),
              sources: event.sources,
              model: event.model,
            },
          ]);
          setDraft(null);
        }
      };
      while (true) {
        const part = await reader.read();
        buffer += decoder.decode(part.value, { stream: !part.done });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) handle(line);
        if (part.done) break;
      }
      if (buffer.trim()) handle(buffer);
      if (!completed)
        throw new Error("Kết nối kết thúc trước khi model trả lời xong.");
    } catch (e) {
      if (currentText)
        setMessages((previous) => [
          ...previous,
          {
            role: "assistant",
            text: currentText + "\n\n(Đã dừng trước khi hoàn tất.)",
            sources: currentSources,
            model,
          },
        ]);
      setDraft(null);
      setError(
        controller.signal.aborted
          ? "Đã dừng yêu cầu."
          : e instanceof Error
            ? e.message
            : "Không thể kết nối.",
      );
    } finally {
      controllerRef.current = null;
      setLoading(false);
      setProgress("");
    }
  }
  const toolbar = (
        <div className="chat-toolbar">
        <button type="button" disabled={loading || !historyReady} onClick={startConversation} aria-label="Cuộc trò chuyện mới" title="Cuộc trò chuyện mới"><span aria-hidden="true">＋</span> <span className="chat-new-label">Cuộc trò chuyện mới</span></button>
        <details ref={optionsRef} className="chat-options">
          <summary aria-label="Tùy chọn và lịch sử trò chuyện" title="Tùy chọn và lịch sử trò chuyện">⋯ <span className="chat-options-label">Tùy chọn</span></summary>
      <div className="panel chat-settings">
        <h3>Tùy chọn chat</h3>
        <div className="search-filters">
          <label htmlFor="chat-model">
            Model trả lời
            <select
              id="chat-model"
              value={model}
              onChange={(e) => setModel(e.target.value)}
              disabled={loading}
            >
              <option value="">Chọn model</option>
              {CHAT_MODELS.map((name) => (
                <option key={name} value={name} disabled={!models.includes(name)}>
                  {name}{!models.includes(name) ? " · chưa cài" : ""}
                </option>
              ))}
            </select>
          </label>
          {!articleId && !documentId && (
            <>
              <label>
                Loại dữ liệu
                <select
                  value={kind}
                  onChange={(e) => {
                    setKind(e.target.value);
                    if (e.target.value === "documents") setSourceId("");
                  }}
                  disabled={loading}
                >
                  <option value="all">Tất cả</option>
                  <option value="articles">Bài viết</option>
                  <option value="documents">Tài liệu</option>
                </select>
              </label>
              <label htmlFor="chat-source">
                Nguồn tin
                <select
                  id="chat-source"
                  value={sourceId}
                  onChange={(e) => setSourceId(e.target.value)}
                  disabled={loading || kind === "documents"}
                >
                  <option value="">Tất cả nguồn</option>
                  {sources.map((source) => (
                    <option key={source.id} value={source.id}>
                      {source.name} · {source.url}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Đăng từ ngày
                <input
                  type="date"
                  value={from}
                  onChange={(e) => setFrom(e.target.value)}
                  disabled={loading || kind === "documents"}
                />
              </label>
              <label>
                Đăng đến ngày
                <input
                  type="date"
                  value={to}
                  onChange={(e) => setTo(e.target.value)}
                  disabled={loading || kind === "documents"}
                />
              </label>
              <label>
                Tài liệu tải từ ngày
                <input
                  type="date"
                  value={documentFrom}
                  onChange={(e) => setDocumentFrom(e.target.value)}
                  disabled={loading || kind === "articles"}
                />
              </label>
              <label>
                Tài liệu tải đến ngày
                <input
                  type="date"
                  value={documentTo}
                  onChange={(e) => setDocumentTo(e.target.value)}
                  disabled={loading || kind === "articles"}
                />
              </label>
            </>
          )}
        </div>
        <button type="button" onClick={loadModels} disabled={loading || modelsLoading}>
          Làm mới model
        </button>
        {modelsLoading && <Activity compact label="Đang tải danh sách model…"/>}
        {modelsError && (
          <p role="alert" className="error">
            {modelsError}
          </p>
        )}
        {!modelsLoading && !modelsError && !models.length && (
          <p>
            Chưa có model trả lời. Trong PowerShell, chạy{" "}
            <code>ollama pull {defaultModel}</code>, rồi bấm Làm mới model.
          </p>
        )}
        <HelpTip>
            AI chỉ đọc dữ liệu đã lưu, không lấy giá trực tiếp. Chọn nguồn tin
            sẽ chỉ tìm bài thuộc nguồn đó. Ngày đăng áp dụng cho bài; ngày tải
            áp dụng cho tài liệu. Lịch sử được lưu trên trình duyệt này.
        </HelpTip>
        <div className="chat-history">
          <h3>Lịch sử trò chuyện</h3>
          <p className="chat-history-hint">Lưu trên trình duyệt này, tối đa 50 cuộc trò chuyện.</p>
          {historyError && <p className="error" role="alert">{historyError}</p>}
          {!historyReady ? <p>Đang tải lịch sử…</p> : conversations.length===0 ? <p>Chưa có cuộc trò chuyện nào.</p> : <ul>
            {conversations.map(item=><li key={item.id}>
              <button type="button" className={item.id===conversationId?'chat-history-selected':undefined} disabled={loading} onClick={()=>selectConversation(item)} title={item.title} aria-current={item.id===conversationId?'true':undefined}>{item.title}</button>
              <button type="button" className="chat-history-delete" disabled={loading} onClick={()=>deleteConversation(item.id)} aria-label={`Xóa cuộc trò chuyện: ${item.title}`} title="Xóa cuộc trò chuyện">×</button>
            </li>)}
          </ul>}
        </div>
      </div>
        </details>
        </div>
  );
  return (
    <section className={`chat-view ${articleId || documentId ? 'chat-view-embedded' : 'chat-view-main'}`}>
      {articleId || documentId ? (
      <div className="page-title">
        <div>
          <p className="eyebrow">TRỢ LÝ DỮ LIỆU CỤC BỘ</p>
          <h2>
            {articleId
              ? "Trao đổi về bài viết này"
              : documentId
                ? "Trao đổi về tài liệu này"
                : "Chat với AI"}
          </h2>
        </div>
        {toolbar}
      </div>
      ) : headerTarget ? createPortal(toolbar,headerTarget) : null}
      {!modelsLoading && !model && <p className="error" role="alert">{modelsError || 'Chưa chọn model trả lời. Mở Tùy chọn để chọn model.'}</p>}
      <div ref={messagesRef} className="chat-messages" aria-live="polite" aria-label="Nội dung cuộc trò chuyện" tabIndex={0}>
        {messages.map((item, index) => (
          <ChatMessage key={`${conversationId}-${index}`} item={item} />
        ))}
        {draft && <ChatMessage item={draft} />}
        {loading && (
          <div role="status"><Activity label={`${progress} (${seconds} giây)`}/><p>
            {seconds >= 15 &&
              model === "qwen3:4b" &&
              "Model 4B chạy trên CPU có thể chậm; bạn có thể dừng và chọn qwen3:0.6b."}
          </p></div>
        )}
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <form onSubmit={send} className="chat-compose">
        <label className="sr-only" htmlFor="chat-message">Câu hỏi của bạn</label>
        <div className="chat-compose-row">
        <div className="chat-input-wrap">
        <textarea
          ref={composerRef}
          id="chat-message"
          rows={1}
          maxLength={1000}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
          placeholder="Nhập câu hỏi về dữ liệu đã lưu…"
          disabled={loading}
        />
        <small className="chat-char-count">{message.length}/1000</small>
        </div>
          {!loading ? <button type="submit" disabled={!historyReady || !model || !message.trim()}>
            Gửi câu hỏi
          </button> : (
            <button
              type="button"
              onClick={() => controllerRef.current?.abort()}
            >
              Dừng tạo
            </button>
          )}
        </div>
      </form>
    </section>
  );
}

function ChatMessage({ item }: { item: Message }) {
  return (
    <article className={`chat-message ${item.role}`}>
      <strong>{item.role === "user" ? "Bạn" : `AI · ${item.model}`}</strong>
      <p className="chat-text">{item.role === 'assistant' ? renderChatText(item.text) : item.text}</p>
      {item.sources && item.sources.length > 0 && (
        <details className="chat-references">
          <summary>Xem dẫn chứng ({item.sources.length})</summary>
          <strong>Nguồn tham khảo đã gửi cho AI</strong>
          {item.sources.map((reference) => (
            <div key={reference.number}>
              <a href={reference.url} target="_blank" rel="noreferrer">
                [{reference.number}] {reference.title}
              </a>
              <small>
                {reference.source} ·{" "}
                {reference.contentKind === "document"
                  ? "Tài liệu"
                  : formatReferenceDate(reference.publishedAt)}
                {reference.contentKind === "summary" ? " · Tóm tắt" : ""}
                {reference.location ? ` · ${reference.location}` : ""}
                {reference.truncated ? " · AI chỉ đọc 7.000 ký tự đầu" : ""}
              </small>
              <details>
                <summary>Xem đoạn trích</summary>
                <p className="chat-text">{reference.excerpt}</p>
              </details>
            </div>
          ))}
        </details>
      )}
    </article>
  );
}

function renderChatText(text:string) {
  const normalized=text.replace(/\\([*_])/g,'$1');
  return normalized.split(/(\*\*[^*\n]+\*\*)/g).map((part,index)=>
    part.startsWith('**') && part.endsWith('**') ? <strong key={index}>{part.slice(2,-2)}</strong> : part,
  );
}

function formatReferenceDate(value:string|null):string {
  if (!value) return 'Không rõ ngày đăng';
  const date=new Date(value);
  if (Number.isNaN(date.getTime())) return 'Không rõ ngày đăng';
  const two=(number:number)=>String(number).padStart(2,'0');
  return `${two(date.getUTCHours())}:${two(date.getUTCMinutes())} · ${two(date.getUTCDate())}-${two(date.getUTCMonth()+1)}-${date.getUTCFullYear()}`;
}
