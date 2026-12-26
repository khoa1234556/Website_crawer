"use client";
import { useState } from "react";
import Activity from './activity';
import HelpTip from './help-tip';
import { Pagination } from "./table-pagination";
import ArticlesTable, { type Article } from "./articles-table";
import { type SortState } from "./table-sort";

type Source = { id: number; name: string; url: string };
type Result = {
  mode: "semantic" | "filter";
  total?: number;
  results: Article[];
};
type SearchParams = {
  query: string;
  kind: string;
  sourceId: number | null;
  from: string;
  to: string;
  documentFrom: string;
  documentTo: string;
  indexStatus: string;
};

export default function ArticlesView({
  sources,
  articles,
}: {
  sources: Source[];
  articles: Article[];
}) {
  const [query, setQuery] = useState("");
  const [sourceId, setSourceId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [status, setStatus] = useState("all");
  const [kind, setKind] = useState("all");
  const [documentFrom, setDocumentFrom] = useState(""),
    [documentTo, setDocumentTo] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [applied, setApplied] = useState<SearchParams | null>(null);
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<SortState | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  async function searchPage(
    params: SearchParams,
    nextPage: number,
    nextSort: SortState | null = sort,
  ) {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...params, page: nextPage, sort: nextSort }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Không thể tìm kiếm.");
      setResult(body);
      setPage(nextPage);
      setApplied(params);
      setSort(nextSort);
    } catch (e) {
      setResult(null);
      setError(e instanceof Error ? e.message : "Không thể tìm kiếm.");
    } finally {
      setLoading(false);
    }
  }
  function search(event: React.FormEvent) {
    event.preventDefault();
    void searchPage(
      {
        query,
        kind,
        sourceId: sourceId ? Number(sourceId) : null,
        from,
        to,
        documentFrom,
        documentTo,
        indexStatus: status,
      },
      1,
      null,
    );
  }
  function clear() {
    setQuery("");
    setKind("all");
    setSourceId("");
    setFrom("");
    setTo("");
    setDocumentFrom("");
    setDocumentTo("");
    setStatus("all");
    setResult(null);
    setApplied(null);
    setPage(1);
    setSort(null);
    setError("");
  }
  const shown = error ? [] : (result?.results ?? articles);
  return (
    <section>
      <h2>Tìm kiếm dữ liệu</h2>
      <HelpTip>
        Nhập yêu cầu bằng tiếng Việt để tìm các đoạn có ý nghĩa gần nhau. Bấm
        Tìm kiếm / Lọc với câu hỏi trống để liệt kê cả bài viết và tài liệu đã
        lưu.
      </HelpTip>
      <form className="search-form panel" onSubmit={search}>
        <label htmlFor="query">Yêu cầu tìm kiếm bằng AI</label>
        <textarea
          id="query"
          rows={3}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Ví dụ: thông tin về nguồn cung cà phê giảm"
          maxLength={1000}
        />
        <div className="search-filters">
          <label>
            Loại dữ liệu
            <select
              value={kind}
              onChange={(e) => {
                setKind(e.target.value);
                if (e.target.value === "documents") setSourceId("");
              }}
            >
              <option value="all">Tất cả</option>
              <option value="articles">Bài viết</option>
              <option value="documents">Tài liệu</option>
            </select>
          </label>
          <label>
            Nguồn tin
            <select
              value={sourceId}
              disabled={kind === "documents"}
              onChange={(e) => setSourceId(e.target.value)}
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
              disabled={kind === "documents"}
              onChange={(e) => setFrom(e.target.value)}
            />
          </label>
          <label>
            Đăng đến ngày
            <input
              type="date"
              value={to}
              disabled={kind === "documents"}
              onChange={(e) => setTo(e.target.value)}
            />
          </label>
          <label>
            Tài liệu tải từ ngày
            <input
              type="date"
              value={documentFrom}
              disabled={kind === "articles"}
              onChange={(e) => setDocumentFrom(e.target.value)}
            />
          </label>
          <label>
            Tài liệu tải đến ngày
            <input
              type="date"
              value={documentTo}
              disabled={kind === "articles"}
              onChange={(e) => setDocumentTo(e.target.value)}
            />
          </label>
          <label>
            Trạng thái chỉ mục
            <select value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="all">Tất cả</option>
              <option value="indexed">Đã lập chỉ mục</option>
              <option value="pending">Đang chờ</option>
            </select>
          </label>
        </div>
        <HelpTip>
            Ngày đăng áp dụng cho bài; ngày tải áp dụng cho tài liệu. Chọn nguồn
            tin sẽ chỉ tìm bài thuộc nguồn đó. Tìm AI chỉ dùng dữ liệu đã lập
            chỉ mục.
        </HelpTip>
        <div className="actions">
          <button disabled={loading}>
            {loading ? "Đang tìm…" : "Tìm kiếm / Lọc"}
          </button>
          <button type="button" onClick={clear}>
            Xóa bộ lọc
          </button>
        </div>
      </form>
      {loading && <Activity label="Đang tìm dữ liệu…"/>}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {result && (
        <p role="status">
          {result.mode === "semantic"
            ? "Kết quả tìm kiếm ngữ nghĩa"
            : "Dữ liệu phù hợp bộ lọc"}
          : {result.results.length}
          {result.total !== undefined ? ` / ${result.total}` : ""} kết quả.{" "}
          {result.mode === "semantic"
            ? "Tối đa 20 kết quả từ các đoạn phù hợp nhất."
            : "Hiển thị tối đa 20 kết quả mới."}
        </p>
      )}
      {!error && shown.length === 0 && (
        <p>{result ? "Không tìm thấy bài phù hợp." : "Chưa có bài viết."}</p>
      )}
      {!error && shown.length > 0 && (
        <ArticlesTable
          key={result?.mode ?? "default"}
          articles={shown}
          paginate={!result}
          externalSort={sort}
          onExternalSort={
            result?.mode === "filter" && applied
              ? (next) => void searchPage(applied, 1, next)
              : undefined
          }
        />
      )}
      {result?.mode === "filter" && applied && (
        <Pagination
          page={page}
          pages={Math.max(1, Math.ceil((result.total ?? 0) / 20))}
          total={result.total ?? 0}
          onPage={(next) => void searchPage(applied, next)}
        />
      )}
    </section>
  );
}
