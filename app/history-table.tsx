"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Pagination, useTablePage } from "./table-pagination";
import TableDate from "./table-date";
import Activity from './activity';
import { SortHeader, useTableSort } from "./table-sort";

export type Job = {
  id: number;
  source_id: number;
  source_name: string;
  status: string;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  discovered: number;
  new_count: number;
  updated_count: number;
  error: string | null;
  item_total: number | null;
  item_attempted: number | null;
};
const statuses: Record<string, string> = {
  queued: "Đang chờ",
  running: "Đang chạy",
  completed: "Hoàn tất",
  error: "Lỗi",
};

export default function HistoryTable({ jobs }: { jobs: Job[] }) {
  const router = useRouter();
  const sorting = useTableSort(jobs, (job, column) =>
    column === "status"
      ? (statuses[job.status] ?? job.status)
      : job[column as keyof Job],
  );
  const pagination = useTablePage(sorting.rows);
  function changeSort(column: string) {
    sorting.change(column);
    pagination.setPage(1);
  }
  if (!jobs.length) return <p>Chưa có lịch sử thu thập.</p>;
  return (
    <>
      <div
        className="records-table-wrap"
        role="region"
        aria-label="Lịch sử thu thập"
        tabIndex={0}
      >
        <table className="records-table history-table">
          <caption className="sr-only">Lịch sử các lượt thu thập</caption>
          <thead>
            <tr>
              {[
                ["id", "ID lượt"],
                ["source_name", "Nguồn"],
                ["status", "Trạng thái"],
                ["created_at", "Tạo lúc"],
                ["started_at", "Bắt đầu"],
                ["finished_at", "Kết thúc"],
                ["discovered", "Phát hiện"],
                ["new_count", "Bài mới"],
                ["updated_count", "Cập nhật"],
                ["error", "Lỗi"],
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
            {pagination.rows.map((job) => (
              <tr
                key={job.id}
                className="detail-row"
                tabIndex={0}
                onClick={(event) => {
                  if (
                    !(event.target as HTMLElement).closest(
                      "a,button,input,select,details",
                    )
                  )
                    router.push(`/detail/job/${job.id}`);
                }}
                onKeyDown={(event) => {
                  if (
                    event.key === "Enter" &&
                    event.target === event.currentTarget
                  )
                    router.push(`/detail/job/${job.id}`);
                }}
              >
                <td>
                  <Link href={`/detail/job/${job.id}`}>#{job.id}</Link>
                </td>
                <td>
                  <span className="history-source-name" title={job.source_name}>
                    {job.source_name}
                  </span>
                  <small className="history-source-id">
                    Nguồn #{job.source_id}
                  </small>
                </td>
                <td>
                  {job.status==='running'?<Activity compact label={job.item_total?`Đã thử ${job.item_attempted ?? 0}/${job.item_total}`:'Đang chạy'} value={job.item_total ? (job.item_attempted ?? 0) : undefined} total={job.item_total ?? undefined}/>:<span
                    className={`badge ${job.status === "error" ? "failed" : job.status === "running" ? "running" : "ready"}`}
                  >
                    {statuses[job.status] ?? job.status}
                  </span>}
                </td>
                <td>
                  <TableDate value={job.created_at} />
                </td>
                <td>
                  <TableDate value={job.started_at} />
                </td>
                <td>
                  <TableDate value={job.finished_at} />
                </td>
                <td>{job.discovered}</td>
                <td>{job.new_count}</td>
                <td>{job.updated_count}</td>
                <td className="history-error">
                  <span className="table-clamp">
                    {job.error
                      ? `${job.error.slice(0, 140)}${job.error.length > 140 ? "…" : ""}`
                      : "—"}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pagination
        page={pagination.page}
        pages={pagination.pages}
        total={jobs.length}
        onPage={pagination.setPage}
      />
    </>
  );
}
