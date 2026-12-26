"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Pagination, useTablePage } from "./table-pagination";
import TableDate from "./table-date";
import { SortHeader, useTableSort, type SortState } from "./table-sort";
import { articleSortValue } from "../lib/table-sort.mjs";

export type Article = {
  id: number | string;
  title: string;
  url: string;
  content: string;
  content_kind: string;
  published_at: string | null;
  first_seen_at: string;
  sources: string;
  index_status: string;
  text?: string;
  entityType?: string;
  location?: string;
};

export default function ArticlesTable({
  articles,
  paginate = true,
  externalSort,
  onExternalSort,
}: {
  articles: Article[];
  paginate?: boolean;
  externalSort?: SortState | null;
  onExternalSort?: (sort: SortState) => void;
}) {
  const router = useRouter();
  const sorting = useTableSort(articles, articleSortValue);
  const sort = onExternalSort ? (externalSort ?? null) : sorting.sort;
  function changeSort(column: string) {
    if (onExternalSort)
      onExternalSort({
        column,
        direction:
          sort?.column === column && sort.direction === "asc" ? "desc" : "asc",
      });
    else sorting.change(column);
    pagination.setPage(1);
  }
  const rows = onExternalSort ? articles : sorting.rows;
  const pagination = useTablePage(rows);
  return (
    <>
      <div
        className="records-table-wrap"
        role="region"
        aria-label="Danh sách bài viết"
        tabIndex={0}
      >
        <table className="records-table articles-table">
          <caption className="sr-only">
            Danh sách bài viết và kết quả tìm kiếm
          </caption>
          <thead>
            <tr>
              {[
                ["title", "Tiêu đề / Link gốc"],
                ["sources", "Nguồn"],
                ["published_at", "Ngày đăng"],
                ["first_seen_at", "Ngày tải lên"],
                ["text", "Trích đoạn"],
                ["content_kind", "Nội dung"],
                ["index_status", "Chỉ mục"],
              ].map(([column, label]) => (
                <SortHeader
                  key={column}
                  column={column}
                  label={label}
                  sort={sort}
                  onSort={changeSort}
                />
              ))}
            </tr>
          </thead>
          <tbody>
            {(paginate ? pagination.rows : rows).map((article) => {
              const destination =
                article.entityType === "document"
                  ? `/documents/${article.id}`
                  : `/detail/article/${article.id}`;
              return (
                <tr
                  key={`${article.entityType ?? "article"}-${article.id}`}
                  className="detail-row"
                  tabIndex={0}
                  onClick={(event) => {
                    if (
                      !(event.target as HTMLElement).closest(
                        "a,button,input,select,details",
                      )
                    )
                      router.push(destination);
                  }}
                  onKeyDown={(event) => {
                    if (
                      event.key === "Enter" &&
                      event.target === event.currentTarget
                    )
                      router.push(destination);
                  }}
                >
                  <td>
                    <Link
                      className="table-clamp table-title"
                      href={destination}
                    >
                      {article.title}
                    </Link>
                    {article.entityType !== "document" && (
                      <div>
                        <a href={article.url} target="_blank" rel="noreferrer">
                          Mở link gốc ↗
                        </a>
                      </div>
                    )}
                  </td>
                  <td>
                    <span className="table-clamp">{article.sources}</span>
                  </td>
                  <td>
                    {article.entityType === "document" ? (
                      "Không áp dụng"
                    ) : (
                      <TableDate value={article.published_at} />
                    )}
                  </td>
                  <td>
                    <TableDate value={article.first_seen_at} />
                  </td>
                  <td className="records-excerpt">
                    <div className="table-clamp">
                      {article.location && (
                        <strong>{article.location}: </strong>
                      )}
                      {(article.text ?? article.content).slice(0, 180)}
                      {(article.text ?? article.content).length > 180
                        ? "…"
                        : ""}
                    </div>
                  </td>
                  <td>
                    {article.content_kind === "document"
                      ? "Tài liệu"
                      : article.content_kind === "summary"
                        ? "Tóm tắt"
                        : article.content_kind === "full"
                          ? "Toàn văn"
                          : "Chưa rõ"}
                  </td>
                  <td>
                    {article.index_status === "indexed"
                      ? "Đã lập chỉ mục"
                      : article.index_status === "pending"
                        ? "Đang chờ"
                        : article.index_status === "error"
                          ? "Lỗi xử lý"
                          : article.index_status}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {paginate && (
        <Pagination
          page={pagination.page}
          pages={pagination.pages}
          total={rows.length}
          onPage={pagination.setPage}
        />
      )}
    </>
  );
}
