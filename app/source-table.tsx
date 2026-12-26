"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Pagination, useTablePage } from "./table-pagination";
import TableDate from "./table-date";
import Activity from './activity';
import { sortSources, sourceStatus, sourceKind } from "./source-sort.mjs";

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
type Props = {
  sources: Source[];
  selected: number[];
  onSelect: (id: number, checked: boolean) => void;
  onRun: (source: Source) => void;
  onEdit: (source: Source) => void;
  onPause: (source: Source) => void;
  onDelete: (source: Source) => void;
};

export default function SourceTable({
  sources,
  selected,
  onSelect,
  onRun,
  onEdit,
  onPause,
  onDelete,
}: Props) {
  const router = useRouter();
  const [sortColumn, setSortColumn] = useState<string | null>(null);
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("asc");
  function changeSort(column: string) {
    if (sortColumn === column)
      setSortDirection((previous) => (previous === "asc" ? "desc" : "asc"));
    else {
      setSortColumn(column);
      setSortDirection("asc");
    }
    pagination.setPage(1);
  }
  function sortableHeader(column: string, label: string) {
    const active = sortColumn === column;
    return (
      <th
        scope="col"
        aria-sort={
          active
            ? sortDirection === "asc"
              ? "ascending"
              : "descending"
            : "none"
        }
      >
        <button
          type="button"
          className="source-sort-button"
          onClick={() => changeSort(column)}
          title={`Sắp xếp ${label} ${active && sortDirection === "asc" ? "giảm dần" : "tăng dần"}`}
        >
          {label}{" "}
          <span aria-hidden="true">
            {active ? (sortDirection === "asc" ? "↑" : "↓") : "↕"}
          </span>
        </button>
      </th>
    );
  }
  const rows = sortSources(sources, sortColumn, sortDirection);
  const pagination = useTablePage(rows);
  return (
    <>
      <div
        className="source-table-wrap"
        role="region"
        aria-label="Danh sách nguồn tin"
        tabIndex={0}
      >
        <table className="source-table">
          <caption className="sr-only">Danh sách link nguồn tin</caption>
          <thead>
            <tr>
              <th scope="col">Chọn</th>
              {sortableHeader("source", "Nguồn / URL")}
              {sortableHeader("kind", "Loại")}
              {sortableHeader("status", "Trạng thái")}
              {sortableHeader("last_crawled_at", "Lần thu thập")}
              {sortableHeader("interval_minutes", "Chu kỳ")}
              <th scope="col">Thao tác</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={7} className="source-empty">
                  Không có nguồn phù hợp.
                </td>
              </tr>
            ) : (
              pagination.rows.map((source) => {
                const status = sourceStatus(source);
                const badgeClass =
                  source.last_status === "running"
                    ? "running"
                    : source.paused
                      ? "paused"
                      : source.last_status === "error"
                        ? "failed"
                        : "ready";
                const isWeb = /^https?:\/\//i.test(source.url);
                return (
                  <tr
                    key={source.id}
                    className="detail-row"
                    tabIndex={0}
                    onClick={(event) => {
                      if (
                        !(event.target as HTMLElement).closest(
                          "a,button,input,select,details",
                        )
                      )
                        router.push(`/detail/source/${source.id}`);
                    }}
                    onKeyDown={(event) => {
                      if (
                        event.key === "Enter" &&
                        event.target === event.currentTarget
                      )
                        router.push(`/detail/source/${source.id}`);
                    }}
                  >
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`Chọn ${source.name}`}
                        checked={selected.includes(source.id)}
                        onChange={(event) =>
                          onSelect(source.id, event.target.checked)
                        }
                      />
                    </td>
                    <td>
                      <strong>
                        <Link href={`/detail/source/${source.id}`}>
                          {source.name}
                        </Link>
                      </strong>
                      <div className="source-table-url">
                        {isWeb ? (
                          <a href={source.url} target="_blank" rel="noreferrer">
                            {source.url}
                          </a>
                        ) : (
                          source.url
                        )}
                      </div>
                    </td>
                    <td>{sourceKind(source)}</td>
                    <td>
                      {source.last_status==='running'?<Activity compact label={source.item_total?`Đã xử lý ${source.item_attempted ?? 0}/${source.item_total}`:status} value={source.item_total?(source.item_attempted ?? 0):undefined} total={source.item_total ?? undefined}/>:<span className={`badge ${badgeClass}`}>{status}</span>}
                    </td>
                    <td>
                      <TableDate
                        value={source.last_crawled_at}
                        empty="Chưa thu thập"
                      />
                    </td>
                    <td>{source.interval_minutes ?? 60} phút</td>
                    <td>
                      <div className="source-table-actions">
                        <button type="button" onClick={() => onRun(source)}>
                          Thu thập ngay
                        </button>
                        <button type="button" onClick={() => onEdit(source)}>
                          Sửa
                        </button>
                        <button type="button" onClick={() => onPause(source)}>
                          {source.paused ? "Tiếp tục" : "Tạm dừng"}
                        </button>
                        <button
                          type="button"
                          className="danger"
                          onClick={() => onDelete(source)}
                        >
                          Xóa
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      <Pagination
        page={pagination.page}
        pages={pagination.pages}
        total={rows.length}
        onPage={pagination.setPage}
      />
    </>
  );
}
