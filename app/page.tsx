"use client";
import { useCallback, useEffect, useState } from "react";
import ArticlesView from "./articles-view";
import ChatView from "./chat-view";
import SourceTable from "./source-table";
import HistoryTable, { type Job } from "./history-table";
import DocumentsView from "./documents-view";
import TrendingView from "./trending-view";
import SettingsView from "./settings-view";
import Activity from "./activity";
import HelpTip from "./help-tip";

type Source = {
  id: number;
  name: string;
  url: string;
  kind: string;
  paused: number;
  interval_minutes: number;
  next_run_at: string | null;
  last_status: string | null;
  last_crawled_at: string | null;
  item_total: number | null;
  item_attempted: number | null;
  article_hosts: string;
};
type Article = {
  id: number;
  title: string;
  url: string;
  content: string;
  content_kind: string;
  published_at: string | null;
  first_seen_at: string;
  sources: string;
  index_status: string;
};
type Data = {
  sources: Source[];
  articles: Article[];
  jobs: Job[];
  stats?: {
    sources: number;
    activeSources: number;
    pausedSources: number;
    articles: number;
    completed: number;
    discovered: number;
    errors: number;
    running: number;
  };
};
export default function Home() {
  const [data, setData] = useState<Data>({
    sources: [],
    articles: [],
    jobs: [],
  });
  const [tab, setTab] = useState("Tổng quan");
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [jobId, setJobId] = useState<number | null>(null);
  const [urls, setUrls] = useState("");
  const [types, setTypes] = useState<Record<number, string>>({});
  const [articleHosts, setArticleHosts] = useState<Record<number, string>>({});
  const [lineStatus, setLineStatus] = useState<Record<number, string>>({});
  const [permission, setPermission] = useState(false);
  const [adding, setAdding] = useState(false);
  const [sourceQuery, setSourceQuery] = useState("");
  const [selected, setSelected] = useState<number[]>([]);
  const [editing, setEditing] = useState<Source | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false),
    [actionPending, setActionPending] = useState(0);
  const [chatHeaderTarget, setChatHeaderTarget] =
    useState<HTMLDivElement | null>(null);
  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/data", { cache: "no-store" });
      const payload = await response.json();
      if (!response.ok)
        throw new Error(payload.error || "Không tải được dữ liệu");
      setData(payload);
      setLoadError("");
    } catch (e) {
      setLoadError(String(e));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    const first = setTimeout(refresh, 0);
    const timer = setInterval(refresh, 10000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [refresh]);
  useEffect(() => {
    const timer = setTimeout(() => {
      const requested = new URLSearchParams(window.location.search).get("tab");
      const tabs: Record<string, string> = {
        sources: "Nguồn tin",
        articles: "Bài viết",
        history: "Lịch sử thu thập",
        documents: "Tài liệu",
        trending: "Trending",
        settings: "Cài đặt",
      };
      if (requested && tabs[requested]) setTab(tabs[requested]);
    }, 0);
    return () => clearTimeout(timer);
  }, []);
  async function action(body: object) {
    setActionPending((n) => n + 1);
    try {
      const response = await fetch("/api/data", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      if (result.id) setJobId(result.id);
      setError("");
      await refresh();
      return true;
    } catch (e) {
      setError(String(e));
      return false;
    } finally {
      setActionPending((n) => Math.max(0, n - 1));
    }
  }
  async function manualRefresh() {
    setRefreshing(true);
    try {
      await refresh();
    } finally {
      setRefreshing(false);
    }
  }
  const lines = urls.split(/\r?\n/);
  function validateLine(value: string) {
    if (!value.trim()) return "";
    try {
      const url = new URL(value.trim());
      if (
        !["http:", "https:"].includes(url.protocol) ||
        url.username ||
        url.password
      )
        return "Chỉ chấp nhận URL HTTP(S) không có tài khoản.";
      if (url.port || !url.hostname.includes("."))
        return "Hãy nhập tên miền công khai, không kèm cổng.";
      return "";
    } catch {
      return "URL chưa hợp lệ. Ví dụ: https://example.com/feed.xml";
    }
  }
  async function addSources(event: React.FormEvent) {
    event.preventDefault();
    if (!permission) {
      setError("Hãy xác nhận bạn đã kiểm tra điều khoản nguồn.");
      return;
    }
    setAdding(true);
    setError("");
    const statuses: Record<number, string> = {};
    try {
      for (const [index, line] of lines.entries()) {
        if (!line.trim()) continue;
        const invalid = validateLine(line);
        if (invalid) {
          statuses[index] = invalid;
          continue;
        }
        try {
          const response = await fetch("/api/data", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "add",
              url: line.trim(),
              kind: types[index] ?? "rss",
              articleHosts: articleHosts[index] ?? "",
              permission,
            }),
          });
          const result = await response.json();
          statuses[index] = response.ok ? "Đã thêm" : result.error;
        } catch {
          statuses[index] = "Không thể kết nối ứng dụng.";
        }
      }
      setLineStatus(statuses);
      await refresh();
    } finally {
      setAdding(false);
    }
  }
  const titles: Record<string, string> = {
    "Tổng quan": "Tổng quan hệ thống",
    "Nguồn tin": "Quản lý nguồn crawl",
    "Bài viết": "Tìm kiếm dữ liệu",
    Trending: "Trending",
    "Tài liệu": "Tài liệu",
    "Chat với AI": "Chat với AI",
    "Lịch sử thu thập": "Lịch sử thu thập",
    "Cài đặt": "Cài đặt",
  };
  return (
    <div className="app-shell">
      <header
        className={tab === "Chat với AI" ? "topbar topbar-has-chat" : "topbar"}
      >
        <div className="topbar-brand">
          <div className="brand-mark">M</div>
          <div className="brand-copy">
            <p className="eyebrow">KHÔNG GIAN NGHIÊN CỨU</p>
            <span className="brand-name">Market News Crawler</span>
          </div>
        </div>
        <h1 className="topbar-title">{titles[tab] ?? tab}</h1>
        <div
          ref={setChatHeaderTarget}
          className="topbar-chat-actions"
          hidden={tab !== "Chat với AI"}
        />
        {tab === "Tổng quan" && (
          <button
            className="topbar-refresh"
            disabled={refreshing}
            onClick={() => void manualRefresh()}
          >
            Làm mới
          </button>
        )}
      </header>
      <aside className="sidebar">
        <p className="side-label">MENU CHÍNH</p>
        {[
          "Tổng quan",
          "Nguồn tin",
          "Bài viết",
          "Trending",
          "Tài liệu",
          "Chat với AI",
          "Lịch sử thu thập",
          "Cài đặt",
        ].map((item, i) => (
          <button
            className={tab === item ? "active" : ""}
            onClick={() => setTab(item)}
            key={item}
          >
            <span>{["⌂", "↗", "▤", "↗", "▧", "✦", "◷", "⚙"][i]}</span>
            {item}
          </button>
        ))}
        <div className="side-foot" role="status">
          {!loadError && data.jobs.some((job) => job.status === "running") ? (
            <Activity
              compact
              label={`${data.stats?.running ?? 0} tác vụ đang chờ/chạy`}
            />
          ) : (
            <>
              <span className="status-dot" />{" "}
              {loadError
                ? "Không tải được trạng thái"
                : loading && !data.stats
                  ? "Đang tải trạng thái…"
                  : `${data.stats?.running ?? 0} tác vụ đang chờ/chạy`}
            </>
          )}
        </div>
      </aside>
      <main className="workspace">
        {loadError && (
          <p role="alert" className="error error-box">
            {loadError}{" "}
            <button onClick={() => void manualRefresh()}>Thử tải lại</button>
          </p>
        )}
        {(loading || refreshing) && <Activity label="Đang tải dữ liệu…" />}
        {actionPending > 0 && <Activity label="Đang thực hiện thao tác…" />}
        {tab === "Tổng quan" && (
          <section>
            <div className="stats-grid">
              <Stat
                title="Tổng số link"
                value={data.stats?.sources ?? data.sources.length}
                detail={`${data.stats?.activeSources ?? 0} đang hoạt động · ${data.stats?.pausedSources ?? 0} đã ẩn`}
              />
              <Stat
                title="Bài viết đã lưu"
                value={data.stats?.articles ?? data.articles.length}
                detail="Dữ liệu đã crawl vào SQLite"
              />
              <Stat
                title="Lượt crawl hoàn tất"
                value={data.stats?.completed ?? 0}
                detail={`${data.stats?.discovered ?? 0} mục đã phát hiện`}
              />
              <Stat
                title="Đang xử lý"
                value={data.stats?.running ?? 0}
                detail={`${data.stats?.errors ?? 0} lượt crawl lỗi`}
              />
            </div>
            <div className="dashboard-columns">
              <div className="panel">
                <div className="panel-title">
                  <h3>Nguồn mới thêm</h3>
                  <button onClick={() => setTab("Nguồn tin")}>
                    Xem tất cả
                  </button>
                </div>
                {data.sources.slice(0, 5).map((s) => (
                  <div className="mini-row" key={s.id}>
                    <span className="mini-icon">↗</span>
                    <div>
                      <strong>{s.name}</strong>
                      <small>{s.url}</small>
                    </div>
                    <span className="badge">
                      {s.last_status === "running"
                        ? "Đang crawl"
                        : s.paused
                          ? "Đã ẩn"
                          : s.last_status === "error"
                            ? "Lỗi"
                            : "Đã nhập"}
                    </span>
                  </div>
                ))}
                {!data.sources.length && !loading && (
                  <p>Chưa có link nguồn. Mở mục Nguồn tin để thêm link.</p>
                )}
              </div>
              <div className="panel">
                <div className="panel-title">
                  <h3>Crawl gần đây</h3>
                  <button onClick={() => setTab("Lịch sử thu thập")}>
                    Lịch sử
                  </button>
                </div>
                {data.jobs.slice(0, 5).map((j) => (
                  <div className="job-row" key={j.id}>
                    <strong>{j.source_name}</strong>
                    <div className="job-status">
                      {j.status === "running" ? (
                        <Activity
                          compact
                          label={
                            j.item_total
                              ? `Đã thử ${j.item_attempted ?? 0}/${j.item_total}`
                              : "Đang chạy"
                          }
                          value={
                            j.item_total ? (j.item_attempted ?? 0) : undefined
                          }
                          total={j.item_total ?? undefined}
                        />
                      ) : j.status === "completed" ? (
                        "Hoàn tất"
                      ) : j.status === "queued" ? (
                        "Đang chờ"
                      ) : (
                        "Lỗi"
                      )}
                    </div>
                    <small>
                      {j.new_count} bài mới · {j.discovered} phát hiện
                    </small>
                  </div>
                ))}
                {!data.jobs.length && <p>Chưa có hoạt động crawl.</p>}
              </div>
            </div>
          </section>
        )}
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        {tab === "Nguồn tin" && (
          <section>
            <h2>Quản lý nguồn crawl</h2>
            <form onSubmit={addSources}>
              <label htmlFor="source-urls">
                Dán URL nguồn, mỗi dòng một URL
              </label>
              <textarea
                id="source-urls"
                rows={4}
                value={urls}
                onChange={(e) => {
                  setUrls(e.target.value);
                  setLineStatus({});
                  setTypes({});
                  setArticleHosts({});
                }}
                placeholder={
                  "https://example.com/rss.xml\nhttps://example.com/bai-viet"
                }
              />
              <div>
                {lines.map(
                  (line, index) =>
                    line.trim() && (
                      <div className="source-line" key={index}>
                        <span>
                          <strong>Dòng {index + 1}</strong> · {line}
                        </span>
                        <label>
                          Loại nguồn{" "}
                          <select
                            value={types[index] ?? "rss"}
                            onChange={(e) =>
                              setTypes({ ...types, [index]: e.target.value })
                            }
                          >
                            <option value="rss">RSS / Atom</option>
                            <option value="article">Một bài viết</option>
                          </select>
                        </label>
                        {(types[index] ?? "rss") === "rss" && (
                          <label>
                            Host bổ sung{" "}
                            <input
                              placeholder="news.example.com"
                              value={articleHosts[index] ?? ""}
                              onChange={(e) =>
                                setArticleHosts({
                                  ...articleHosts,
                                  [index]: e.target.value,
                                })
                              }
                            />
                          </label>
                        )}
                        {(validateLine(line) || lineStatus[index]) && (
                          <span
                            className={
                              lineStatus[index] === "Đã thêm"
                                ? "success"
                                : "error"
                            }
                          >
                            {validateLine(line) || lineStatus[index]}
                          </span>
                        )}
                      </div>
                    ),
                )}
              </div>
              {adding && <Activity label="Đang thêm nguồn…" />}
              <label className="permission">
                <input
                  type="checkbox"
                  checked={permission}
                  onChange={(e) => setPermission(e.target.checked)}
                />{" "}
                Tôi đã kiểm tra điều khoản nguồn và được phép lưu nội dung công
                khai.
              </label>
              <button disabled={adding || !lines.some((line) => line.trim())}>
                {adding ? "Đang thêm…" : "Thêm nguồn"}
              </button>
            </form>
            <div className="toolbar">
              <input
                aria-label="Tìm nguồn"
                placeholder="Tìm theo tên hoặc URL"
                value={sourceQuery}
                onChange={(e) => setSourceQuery(e.target.value)}
              />
              <button
                onClick={() => setSelected(data.sources.map((s) => s.id))}
              >
                Chọn tất cả
              </button>
              <button
                disabled={!selected.length}
                onClick={() => setSelected([])}
              >
                Bỏ chọn tất cả
              </button>
              <button
                disabled={!selected.length}
                onClick={() => {
                  selected.forEach((sourceId) =>
                    action({ action: "run", sourceId }),
                  );
                  setSelected([]);
                }}
              >
                Crawl đã chọn ({selected.length})
              </button>
            </div>
            <SourceTable
              key={sourceQuery}
              sources={[...data.sources].filter((s) =>
                (s.name + " " + s.url)
                  .toLowerCase()
                  .includes(sourceQuery.toLowerCase()),
              )}
              selected={selected}
              onSelect={(id, checked) =>
                setSelected((previous) =>
                  checked
                    ? [...previous.filter((item) => item !== id), id]
                    : previous.filter((item) => item !== id),
                )
              }
              onRun={(s) => {
                void action({ action: "run", sourceId: s.id });
              }}
              onEdit={setEditing}
              onPause={(s) => {
                void action({
                  action: "schedule",
                  sourceId: s.id,
                  paused: !s.paused,
                  intervalMinutes: s.interval_minutes,
                });
              }}
              onDelete={(s) => {
                if (confirm(`Xóa nguồn ${s.name}?`))
                  void action({ action: "delete", sourceId: s.id });
              }}
            />
            {editing && (
              <EditSource
                source={editing}
                close={() => setEditing(null)}
                save={async (body) => {
                  if (
                    await action({
                      action: "update",
                      sourceId: editing.id,
                      ...body,
                    })
                  )
                    setEditing(null);
                }}
              />
            )}
            {jobId && (
              <p>
                Tác vụ #{jobId}:{" "}
                {data.jobs.find((j) => j.id === jobId)?.status ?? "đang tải"}
              </p>
            )}
          </section>
        )}
        {tab === "Bài viết" && (
          <ArticlesView sources={data.sources} articles={data.articles} />
        )}
        {tab === "Trending" && <TrendingView />}
        {tab === "Cài đặt" && <SettingsView />}
        {tab === "Tài liệu" && <DocumentsView />}
        <div hidden={tab !== "Chat với AI"}>
          <ChatView sources={data.sources} headerTarget={chatHeaderTarget} />
        </div>
        {tab === "Lịch sử thu thập" && (
          <section>
            <h2>Lịch sử thu thập</h2>
            <HelpTip>
              ID lượt xác định lần thu thập; ID nguồn xác định website được thu
              thập.
            </HelpTip>
            <HistoryTable jobs={data.jobs} />
          </section>
        )}
      </main>
    </div>
  );
}

function Stat({
  title,
  value,
  detail,
}: {
  title: string;
  value: number;
  detail: string;
}) {
  return (
    <article className="stat-card">
      <p>{title}</p>
      <strong>{value.toLocaleString("vi-VN")}</strong>
      <small>{detail}</small>
    </article>
  );
}

function EditSource({
  source,
  close,
  save,
}: {
  source: Source;
  close: () => void;
  save: (body: object) => Promise<void>;
}) {
  const [name, setName] = useState(source.name),
    [url, setUrl] = useState(source.url),
    [kind, setKind] = useState(source.kind),
    [interval, setInterval] = useState(source.interval_minutes || 60),
    [paused, setPaused] = useState(Boolean(source.paused)),
    [allowed, setAllowed] = useState(false),
    [articleHosts, setArticleHosts] = useState<string>(() => {
      try {
        return JSON.parse(source.article_hosts || "[]").join(", ");
      } catch {
        return "";
      }
    });
  return (
    <div className="modal-backdrop">
      <form
        className="edit-modal"
        onSubmit={(e) => {
          e.preventDefault();
          void save({
            name,
            url,
            kind,
            intervalMinutes: interval,
            paused,
            articleHosts,
            permission: allowed,
          });
        }}
      >
        <h2>Sửa nguồn</h2>
        <label>
          Tên nguồn
          <input
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label>
          URL
          <input
            required
            value={url}
            onChange={(e) => setUrl(e.target.value)}
          />
        </label>
        <label>
          Loại
          <select value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="rss">RSS / Atom</option>
            <option value="article">Một bài viết</option>
          </select>
        </label>
        <label>
          Host bài viết bổ sung (phân cách bằng dấu phẩy)
          <input
            value={articleHosts}
            onChange={(e) => setArticleHosts(e.target.value)}
            placeholder="news.example.com"
          />
        </label>
        <label>
          Chu kỳ tự crawl (phút, tối thiểu 5)
          <input
            type="number"
            min="5"
            max="10080"
            value={interval}
            onChange={(e) => setInterval(Number(e.target.value))}
          />
        </label>
        <label className="permission">
          <input
            type="checkbox"
            checked={paused}
            onChange={(e) => setPaused(e.target.checked)}
          />{" "}
          Ẩn / tạm dừng crawl tự động
        </label>
        <label className="permission">
          <input
            type="checkbox"
            checked={allowed}
            onChange={(e) => setAllowed(e.target.checked)}
          />{" "}
          Tôi đã kiểm tra điều khoản nguồn
        </label>
        <div className="actions">
          <button type="button" onClick={close}>
            Hủy
          </button>
          <button disabled={!allowed}>Lưu thay đổi</button>
        </div>
      </form>
    </div>
  );
}
