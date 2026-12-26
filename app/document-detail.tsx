"use client";
import { useCallback, useEffect, useState } from "react";
import Activity from './activity';
import BackLink from './back-link';
import { useRouter } from "next/navigation";
import ChatView from "./chat-view";
import { formatRecordDate } from "./records-date";

type DocumentData = {
  document: {
    id: string;
    filename: string;
    file_type: string;
    file_size: number;
    uploaded_at: string;
    status: string;
    error: string | null;
    warnings: string | null;
    indexed_at: string | null;
  };
  segments: { segment_index: number; text: string; location: string }[];
  jobs: {
    id: number;
    created_at: string;
    status: string;
    error: string | null;
  }[];
};
const labels: Record<string, string> = {
  queued: "Đang chờ",
  extracting: "Đang đọc",
  pending_index: "Chờ lập chỉ mục",
  indexing: "Đang lập chỉ mục",
  indexed: "Hoàn tất",
  error: "Lỗi",
  deleting: "Đang xóa",
};
export default function DocumentDetail({ id }: { id: string }) {
  const router = useRouter(),
    [data, setData] = useState<DocumentData | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [showAll, setShowAll] = useState(false);
  const refresh = useCallback(async () => {
    try {
      const response = await fetch(`/api/documents/${id}`, {
          cache: "no-store",
        }),
        body = await response.json();
      if (!response.ok) throw new Error(body.error);
      setData(body);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không tải được tài liệu.");
    }
  }, [id]);
  useEffect(() => {
    const first = setTimeout(refresh, 0),
      timer = setInterval(refresh, 4000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [refresh]);
  async function retry(ocrMode: "auto" | "force") {
    setBusy(true);
    try {
      const response = await fetch(`/api/documents/${id}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ocrMode }),
        }),
        body = await response.json();
      if (!response.ok) throw new Error(body.error);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không thể xử lý lại.");
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    if (
      !confirm(
        "Xóa bản sao trong ứng dụng, nội dung và vector của tài liệu này? Tệp gốc ở vị trí bạn chọn sẽ không bị xóa.",
      )
    )
      return;
    setBusy(true);
    try {
      const response = await fetch(`/api/documents/${id}`, {
          method: "DELETE",
        }),
        body = await response.json();
      if (!response.ok) throw new Error(body.error);
      router.push("/?tab=documents");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không thể xóa.");
      setBusy(false);
    }
  }
  const doc = data?.document,
    segments = data?.segments ?? [];
  return (
    <main className="detail-page">
      <BackLink href="/?tab=documents">Về danh sách tài liệu</BackLink>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!data && !error && <Activity label="Đang tải tài liệu…"/>}
      {busy && <Activity label="Đang thực hiện thao tác…"/>}
      {doc && (
        <>
          <header>
            <p className="eyebrow">CHI TIẾT TÀI LIỆU</p>
            <h1>{doc.filename}</h1>
          </header>
          <div className="detail-card">
            <dl>
              <dt>Loại / kích thước</dt>
              <dd>
                {doc.file_type.toUpperCase()} ·{" "}
                {(doc.file_size / 1024 / 1024).toFixed(2)} MB
              </dd>
              <dt>Ngày tải</dt>
              <dd>{formatRecordDate(doc.uploaded_at)}</dd>
              <dt>Trạng thái</dt>
              <dd>{['extracting','indexing'].includes(doc.status) || (doc.status==='deleting' && !doc.error)?<Activity compact label={labels[doc.status] ?? doc.status}/>:labels[doc.status] ?? doc.status}</dd>
              <dt>Lập chỉ mục lúc</dt>
              <dd>{formatRecordDate(doc.indexed_at)}</dd>
            </dl>
            {doc.error && <p className="error">{doc.error}</p>}
            {doc.warnings && <p>{doc.warnings}</p>}
            <div className="actions">
              <a href={`/api/documents/${id}/file`}>Tải bản gốc</a>
              <button
                disabled={
                  busy ||
                  ["queued", "extracting", "indexing"].includes(doc.status)
                }
                onClick={() => void retry("auto")}
              >
                Xử lý lại
              </button>
              {doc.file_type === "pdf" && (
                <button
                  disabled={
                    busy ||
                    ["queued", "extracting", "indexing"].includes(doc.status)
                  }
                  onClick={() => void retry("force")}
                >
                  Xử lý lại bằng OCR
                </button>
              )}
              <button
                className="danger"
                disabled={busy}
                onClick={() => void remove()}
              >
                Xóa tài liệu
              </button>
            </div>
          </div>
          <details>
            <summary>Lịch sử xử lý</summary>
            {data.jobs.length === 0 ? (
              <p>Chưa có lượt xử lý.</p>
            ) : (
              <ul>
                {data.jobs.map((job) => (
                  <li key={job.id}>
                    #{job.id} · {formatRecordDate(job.created_at)} ·{" "}
                    {labels[job.status] ?? job.status}
                    {job.error && <span className="error"> · {job.error}</span>}
                  </li>
                ))}
              </ul>
            )}
          </details>
          <h2>Nội dung trích xuất</h2>
          {!segments.length ? (
            <p>Chưa có nội dung trích xuất.</p>
          ) : (
            <div className="detail-card">
              {(showAll ? segments : segments.slice(0, 100)).map((segment) => (
                <section key={segment.segment_index}>
                  <h3>{segment.location}</h3>
                  <p className="detail-content">{segment.text}</p>
                </section>
              ))}
              {segments.length > 100 && !showAll && (
                <button onClick={() => setShowAll(true)}>
                  Xem tất cả {segments.length} đoạn
                </button>
              )}
            </div>
          )}
          {segments.length > 0 && <ChatView sources={[]} documentId={id} />}
        </>
      )}
    </main>
  );
}
