"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import ChatView from "./chat-view";
import { formatRecordDate } from "./records-date";
import Activity from './activity';
import HelpTip from './help-tip';
import BackLink from './back-link';
import RssProgressView, { type RssProgress } from './rss-progress';

type Source = {
  id: number;
  name: string;
  url: string;
  kind: string;
  paused: number;
  interval_minutes: number;
  next_run_at: string | null;
  retry_after_at: string | null;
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
  last_seen_at: string | null;
  indexed_at: string | null;
  index_status: string;
};
type Job = {
  id: number;
  source_id: number;
  source_name?: string;
  source_url?: string;
  source_kind?: string;
  status: string;
  job_type: string;
  feed_loaded: number;
  target_article_id: number | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  discovered: number;
  new_count: number;
  updated_count: number;
  error: string | null;
};
type Data = {
  source?: Source;
  article?: Article;
  articles?: Article[];
  sources?: Source[];
  job?: Job;
  progressJob?: Job | null;
  jobs?: Job[];
  queue?: {total:number;pending:number;retry:number;done:number};
  queueErrors?: {url:string;error:string|null;next_attempt_at:string|null}[];
  rssProgress?: RssProgress|null;
};
type Kind = "source" | "article" | "job";
const labels: Record<string, string> = {
  queued: "Đang chờ",
  running: "Đang chạy",
  completed: "Hoàn tất",
  error: "Lỗi",
};

export default function DetailView({ kind, id }: { kind: Kind; id: number }) {
  const router = useRouter();
  const [data, setData] = useState<Data | null>(null),
    [error, setError] = useState(""),
    [actionError, setActionError] = useState("");
  const [pending, setPending] = useState(false),
    [jobId, setJobId] = useState<number | null>(null),
    [editing, setEditing] = useState(false),
    [sourceId, setSourceId] = useState("");
  const refresh = useCallback(async () => {
    try {
      const response = await fetch(`/api/detail?kind=${kind}&id=${id}`, {
        cache: "no-store",
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error);
      setData(body);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không tải được chi tiết.");
    }
  }, [kind, id]);
  useEffect(() => {
    const first = setTimeout(refresh, 0);
    const timer = setInterval(refresh, 5000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [refresh]);
  async function action(body: object) {
    setPending(true);
    setActionError("");
    try {
      const response = await fetch("/api/data", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      if (result.id) setJobId(result.id);
      await refresh();
      return true;
    } catch (e) {
      setActionError(
        e instanceof Error ? e.message : "Không thực hiện được thao tác.",
      );
      return false;
    } finally {
      setPending(false);
    }
  }
  const source = data?.source,
    article = data?.article,
    job = data?.job;
  const rssSources = (data?.sources ?? []).filter((item) => {
    try {
      const hosts = JSON.parse(item.article_hosts || "[]");
      return item.kind === "rss" && article && (new URL(item.url).hostname === new URL(article.url).hostname || (Array.isArray(hosts) && hosts.includes(new URL(article.url).hostname)));
    } catch {
      return false;
    }
  });
  const selectedSource = rssSources.some((item) => String(item.id) === sourceId)
    ? sourceId
    : String(rssSources[0]?.id ?? "");
  return (
    <main className="detail-page">
      <BackLink href={`/?tab=${kind === "source" ? "sources" : kind === "article" ? "articles" : "history"}`}>
        Về danh sách
      </BackLink>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {actionError && (
        <p className="error" role="alert">
          {actionError}
        </p>
      )}
      {!data && !error && <Activity label="Đang tải chi tiết…"/>}
      {pending && <Activity label="Đang thực hiện thao tác…"/>}
      {jobId && (
        <p role="status">
          Đã tạo tác vụ #{jobId}.{" "}
          <Link href={`/detail/job/${jobId}`}>Xem tiến độ</Link>
        </p>
      )}
      {source && (
        <>
          <header>
            <p className="eyebrow">CHI TIẾT NGUỒN</p>
            <h1>{source.name}</h1>
            <p>
              <a
                href={source.url.startsWith("http") ? source.url : undefined}
                target="_blank"
                rel="noreferrer"
              >
                {source.url}
              </a>
            </p>
          </header>
          <div className="detail-card">
            <dl>
              <dt>Loại nguồn</dt>
              <dd>
                {source.kind === "rss"
                  ? "RSS / Atom"
                  : source.kind === "article"
                    ? "Một bài viết"
                    : "Mẫu"}
              </dd>
              <dt>Trạng thái</dt>
              <dd>{source.paused ? "Tạm dừng" : "Đang hoạt động"}</dd>
              <dt>Chu kỳ</dt>
              <dd>{source.interval_minutes} phút</dd>
              <dt>Lần chạy tiếp theo</dt>
              <dd>{formatRecordDate(source.next_run_at)}</dd>
            </dl>
            <div className="actions">
              <button
                disabled={pending}
                onClick={() =>
                  void action({ action: "run", sourceId: source.id })
                }
              >
                Thu thập ngay
              </button>
              <button disabled={pending} onClick={() => setEditing(!editing)}>
                Sửa
              </button>
              <button
                disabled={pending}
                onClick={() =>
                  void action({
                    action: "schedule",
                    sourceId: source.id,
                    paused: !source.paused,
                    intervalMinutes: source.interval_minutes,
                  })
                }
              >
                {source.paused ? "Tiếp tục" : "Tạm dừng"}
              </button>
              <button
                disabled={pending}
                className="danger"
                onClick={async () => {
                  if (
                    confirm(`Xóa nguồn ${source.name}?`) &&
                    (await action({ action: "delete", sourceId: source.id }))
                  )
                    router.push("/?tab=sources");
                }}
              >
                Xóa
              </button>
              {source.kind === "rss" && (
                <button
                  disabled={pending}
                  onClick={() =>
                    void action({ action: "enrich", sourceId: source.id })
                  }
                >
                  Lấy toàn văn bài RSS
                </button>
              )}
            </div>
            {source.kind === "rss" && (
              <HelpTip>
                  Mỗi lượt xử lý tối đa 50 bài chưa có toàn văn; việc lấy trang
                  tuân theo robots.txt và giới hạn truy cập.
              </HelpTip>
            )}
            {editing && (
              <SourceEditor
                source={source}
                disabled={pending}
                onCancel={() => setEditing(false)}
                onSave={async (values) => {
                  if (
                    await action({
                      action: "update",
                      sourceId: source.id,
                      ...values,
                    })
                  )
                    setEditing(false);
                }}
              />
            )}
          </div>
          {data?.progressJob && data.rssProgress && <div className="detail-card"><p>Tác vụ <Link href={`/detail/job/${data.progressJob.id}`}>#{data.progressJob.id}</Link> · {labels[data.progressJob.status] ?? data.progressJob.status}</p><RssProgressView progress={data.rssProgress} status={data.progressJob.status} feedLoaded={Boolean(data.progressJob.feed_loaded)} sourceKind={source.kind}/></div>}
          <h2>Bài viết thuộc nguồn</h2>
          <HelpTip>Hiển thị tối đa 500 bài phát hiện gần đây.</HelpTip>
          {!data?.articles?.length ? (
            <p>Chưa có bài viết.</p>
          ) : (
            <ul className="detail-list">
              {data.articles.map((item) => (
                <li key={item.id}>
                  <Link href={`/detail/article/${item.id}`}>{item.title}</Link>{" "}
                  ·{" "}
                  {item.content_kind === "summary"
                    ? "Tóm tắt"
                    : item.content_kind === "full"
                      ? "Toàn văn"
                      : "Chưa rõ"}{" "}
                  · {formatRecordDate(item.published_at)}
                </li>
              ))}
            </ul>
          )}
          <h2>Lượt thu thập gần đây</h2>
          {!data?.jobs?.length ? (
            <p>Chưa có lượt thu thập.</p>
          ) : (
            <ul className="detail-list">
              {data.jobs.map((item) => (
                <li key={item.id}>
                  <Link href={`/detail/job/${item.id}`}>Tác vụ #{item.id}</Link>{" "}
                  · {labels[item.status] ?? item.status} ·{" "}
                  {formatRecordDate(item.created_at)}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {article && (
        <>
          <header>
            <p className="eyebrow">CHI TIẾT BÀI VIẾT</p>
            <h1>{article.title}</h1>
            <p>
              <a href={article.url} target="_blank" rel="noreferrer">
                Mở bài gốc ↗
              </a>
            </p>
          </header>
          <div className="detail-card">
            <dl>
              <dt>Nguồn</dt>
              <dd>
                {data?.sources?.length
                  ? data.sources.map((item, index) => (
                      <span key={item.id}>
                        {index > 0 ? ", " : ""}
                        <Link href={`/detail/source/${item.id}`}>
                          {item.name}
                        </Link>
                      </span>
                    ))
                  : "Nguồn đã xóa"}
              </dd>
              <dt>Ngày đăng</dt>
              <dd>{formatRecordDate(article.published_at)}</dd>
              <dt>Ngày phát hiện</dt>
              <dd>{formatRecordDate(article.first_seen_at)}</dd>
              <dt>Lần ghi nhận gần nhất</dt>
              <dd>{formatRecordDate(article.last_seen_at)}</dd>
              <dt>Nội dung</dt>
              <dd>
                {article.content_kind === "full"
                  ? "Toàn văn"
                  : article.content_kind === "summary"
                    ? "Tóm tắt"
                    : "Chưa rõ"}
              </dd>
              <dt>Chỉ mục</dt>
              <dd>
                {article.index_status === "indexed"
                  ? "Đã lập chỉ mục"
                  : article.index_status === "pending"
                    ? "Đang chờ"
                    : article.index_status}
              </dd>
            </dl>
            {rssSources.length > 0 && (
              <div className="actions">
                <label>
                  Nguồn RSS{" "}
                  <select
                    value={selectedSource}
                    onChange={(event) => setSourceId(event.target.value)}
                  >
                    {rssSources.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name} · {item.url}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  disabled={pending || !selectedSource}
                  onClick={() =>
                    void action({
                      action: "enrich",
                      sourceId: Number(selectedSource),
                      articleId: article.id,
                    })
                  }
                >
                  Lấy / cập nhật toàn văn
                </button>
              </div>
            )}
            <h2>Nội dung đã lưu</h2>
            <p className="detail-content">{article.content}</p>
          </div>
          <ChatView sources={data?.sources ?? []} articleId={article.id} />
        </>
      )}
      {job && (
        <>
          <header>
            <p className="eyebrow">CHI TIẾT LƯỢT THU THẬP</p>
            <h1>Tác vụ #{job.id}</h1>
            <p>
              <Link href={`/detail/source/${job.source_id}`}>
                {job.source_name}
              </Link>
            </p>
          </header>
          <div className="detail-card">
            <dl>
              <dt>Loại</dt>
              <dd>
                {job.job_type === "enrich"
                  ? "Lấy toàn văn bài RSS"
                  : "Thu thập nguồn"}
              </dd>
              <dt>Trạng thái</dt>
              <dd>{job.status==='running' && !data?.rssProgress?.total?<Activity compact label="Đang chạy"/>:labels[job.status] ?? job.status}</dd>
              <dt>Tạo lúc</dt>
              <dd>{formatRecordDate(job.created_at)}</dd>
              <dt>Bắt đầu</dt>
              <dd>{formatRecordDate(job.started_at)}</dd>
              <dt>Kết thúc</dt>
              <dd>{formatRecordDate(job.finished_at)}</dd>
              <dt>Phát hiện</dt>
              <dd>{job.discovered}</dd>
              <dt>Bài mới</dt>
              <dd>{job.new_count}</dd>
              <dt>Bài cập nhật</dt>
              <dd>{job.updated_count}</dd>
              {job.target_article_id && (
                <>
                  <dt>Bài viết</dt>
                  <dd>
                    <Link href={`/detail/article/${job.target_article_id}`}>
                      Xem bài #{job.target_article_id}
                    </Link>
                  </dd>
                </>
              )}
            </dl>
            {data?.rssProgress && <RssProgressView progress={data.rssProgress} status={job.status} feedLoaded={Boolean(job.feed_loaded)} sourceKind={job.source_kind}/>}
            {job.error && (
              <>
                <h2>Lỗi chi tiết</h2>
                <p className="error detail-content">{job.error}</p>
              </>
            )}
          </div>
        </>
      )}
    </main>
  );
}

function SourceEditor({
  source,
  disabled,
  onCancel,
  onSave,
}: {
  source: Source;
  disabled: boolean;
  onCancel: () => void;
  onSave: (value: object) => Promise<void>;
}) {
  const [name, setName] = useState(source.name),
    [url, setUrl] = useState(source.url),
    [kind, setKind] = useState(source.kind),
    [interval, setInterval] = useState(source.interval_minutes),
    [articleHosts, setArticleHosts] = useState(() => { try { return JSON.parse(source.article_hosts || "[]").join(", "); } catch { return ""; } }),
    [paused, setPaused] = useState(Boolean(source.paused)),
    [permission, setPermission] = useState(false);
  return (
    <form
      className="detail-edit"
      onSubmit={(event) => {
        event.preventDefault();
        void onSave({
          name,
          url,
          kind,
          intervalMinutes: interval,
          articleHosts,
          paused,
          permission,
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
        <input required value={url} onChange={(e) => setUrl(e.target.value)} />
      </label>
      <label>
        Loại
        <select value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="rss">RSS / Atom</option>
          <option value="article">Một bài viết</option>
        </select>
      </label>
      <label>
        Chu kỳ (phút)
        <input
          type="number"
          min="5"
          max="10080"
          value={interval}
          onChange={(e) => setInterval(Number(e.target.value))}
        />
      </label>
      <label>Host bài viết bổ sung (phân cách bằng dấu phẩy)
        <input value={articleHosts} onChange={(e) => setArticleHosts(e.target.value)} placeholder="news.example.com" />
      </label>
      <label>
        <input
          type="checkbox"
          checked={paused}
          onChange={(e) => setPaused(e.target.checked)}
        />{" "}
        Tạm dừng
      </label>
      <label>
        <input
          type="checkbox"
          checked={permission}
          onChange={(e) => setPermission(e.target.checked)}
        />{" "}
        Tôi đã kiểm tra điều khoản nguồn
      </label>
      <div className="actions">
        <button type="submit" disabled={disabled || !permission}>
          Lưu
        </button>
        <button type="button" onClick={onCancel}>
          Hủy
        </button>
      </div>
    </form>
  );
}
