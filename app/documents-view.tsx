"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Activity from './activity';
import HelpTip from './help-tip';
import Link from "next/link";
import { Pagination, useTablePage } from "./table-pagination";
import TableDate from "./table-date";
import { SortHeader, useTableSort } from "./table-sort";

type DocumentRow = {
  id: string;
  filename: string;
  file_type: string;
  file_size: number;
  uploaded_at: string;
  status: string;
  error: string | null;
  warnings: string | null;
  deleted_at: string | null;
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
export default function DocumentsView() {
  const [documents, setDocuments] = useState<DocumentRow[]>([]),
    [files, setFiles] = useState<File[]>([]),
    [force, setForce] = useState(false),
    [busy, setBusy] = useState(false),
    [initialLoading, setInitialLoading] = useState(true),
    [messages, setMessages] = useState<string[]>([]),
    [error, setError] = useState("");
  const sorting = useTableSort(documents, (doc, column) =>
    column === "status"
      ? (labels[doc.status] ?? doc.status)
      : column === "message"
        ? (doc.error ?? doc.warnings)
        : doc[column as keyof DocumentRow],
  );
  const pagination = useTablePage(sorting.rows);
  function changeSort(column: string) {
    sorting.change(column);
    pagination.setPage(1);
  }
  const formRef = useRef<HTMLFormElement>(null);
  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/documents", { cache: "no-store" }),
        data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setDocuments(data.documents);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không tải được tài liệu.");
    } finally { setInitialLoading(false); }
  }, []);
  useEffect(() => {
    const first = setTimeout(refresh, 0),
      timer = setInterval(refresh, 4000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [refresh]);
  async function upload(event: React.FormEvent) {
    event.preventDefault();
    if (!files.length || busy) return;
    if (files.length > 10) {
      setMessages(["Mỗi lần chọn tối đa 10 tệp."]);
      return;
    }
    setBusy(true);
    const results: string[] = [];
    try {
      for (const file of files) {
        if (file.size > 25 * 1024 * 1024) {
          results.push(`${file.name}: vượt 25 MB.`);
          continue;
        }
        try {
          const form = new FormData();
          form.append("file", file);
          form.append(
            "ocrMode",
            force && file.name.toLowerCase().endsWith(".pdf")
              ? "force"
              : "auto",
          );
          const response = await fetch("/api/documents", {
            method: "POST",
            body: form,
          });
          const data = await response.json();
          results.push(
            `${file.name}: ${response.ok ? (data.duplicate ? "đã tồn tại" : "đã nhận, chờ xử lý") : data.error}`,
          );
        } catch {
          results.push(`${file.name}: không thể kết nối.`);
        }
        setMessages([...results]);
      }
      setFiles([]);
      setForce(false);
      formRef.current?.reset();
      await refresh();
    } finally {
      setBusy(false);
    }
  }
  return (
    <section>
      <h2>Tài liệu</h2>
      <HelpTip>
        Tải PDF, Word DOCX, Excel XLSX hoặc ảnh PNG/JPEG để trích xuất chữ và
        tìm kiếm bằng AI.
      </HelpTip>
      <form ref={formRef} onSubmit={upload}>
        <label htmlFor="document-files">
          Chọn tối đa 10 tệp, mỗi tệp tối đa 25 MB
        </label>
        <input
          id="document-files"
          type="file"
          multiple
          accept=".pdf,.docx,.xlsx,.png,.jpg,.jpeg"
          onChange={(event) => {
            setFiles(Array.from(event.target.files ?? []));
            setMessages([]);
          }}
          disabled={busy}
        />
        <label className="permission">
          <input
            type="checkbox"
            checked={force}
            onChange={(event) => setForce(event.target.checked)}
            disabled={busy}
          />{" "}
          Buộc OCR cho toàn bộ trang PDF
        </label>
        <HelpTip>
            OCR đọc chữ trong ảnh; không phân tích biểu đồ hoặc vật thể. PDF tối
            đa 100 trang.
        </HelpTip>
        <button disabled={busy || !files.length}>
          {busy
            ? "Đang tải…"
            : `Tải lên${files.length ? ` (${files.length})` : ""}`}
        </button>
        {busy && <Activity label="Đang tải tài liệu…"/>}
        {messages.length > 0 && (
          <ul aria-live="polite">
            {messages.map((message, index) => (
              <li key={index}>{message}</li>
            ))}
          </ul>
        )}
      </form>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {initialLoading ? <Activity label="Đang tải danh sách tài liệu…"/> : !documents.length ? (
        <p>Chưa có tài liệu.</p>
      ) : (
        <div
          className="records-table-wrap"
          role="region"
          aria-label="Danh sách tài liệu"
          tabIndex={0}
        >
          <table className="records-table documents-table">
            <caption className="sr-only">Danh sách tài liệu tải lên</caption>
            <thead>
              <tr>
                {[
                  ["filename", "Tên tệp"],
                  ["file_type", "Loại"],
                  ["file_size", "Kích thước"],
                  ["uploaded_at", "Ngày tải"],
                  ["status", "Trạng thái"],
                  ["message", "Thông báo"],
                ].map(([column, label]) => (
                  <SortHeader
                    key={column}
                    column={column}
                    label={label}
                    sort={sorting.sort}
                    onSort={changeSort}
                  />
                ))}
              </tr>
            </thead>
            <tbody>
              {pagination.rows.map((doc) => (
                <tr key={doc.id}>
                  <td>
                    <span className="table-clamp">
                      {doc.deleted_at ? (
                        doc.filename
                      ) : (
                        <Link href={`/documents/${doc.id}`}>
                          {doc.filename}
                        </Link>
                      )}
                    </span>
                  </td>
                  <td>{doc.file_type.toUpperCase()}</td>
                  <td>{(doc.file_size / 1024 / 1024).toFixed(2)} MB</td>
                  <td>
                    <TableDate value={doc.uploaded_at} />
                  </td>
                  <td>{['extracting','indexing'].includes(doc.status) || (doc.status==='deleting' && !doc.error)?<Activity compact label={labels[doc.status] ?? doc.status}/>:labels[doc.status] ?? doc.status}</td>
                  <td className="history-error">
                    <span className="table-clamp">
                      {doc.error ?? doc.warnings ?? "—"}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {documents.length > 0 && (
        <Pagination
          page={pagination.page}
          pages={pagination.pages}
          total={documents.length}
          onPage={pagination.setPage}
        />
      )}
    </section>
  );
}
