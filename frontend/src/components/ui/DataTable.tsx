"use client";

import React, { useState } from "react";
import clsx from "clsx";
import { ChevronDown, ChevronUp, ChevronLeft, ChevronRight } from "lucide-react";
import { TableSkeleton } from "./Skeleton";
import { EmptyState } from "./EmptyState";

export interface Column<T> {
  key: string;
  header: string;
  render?: (row: T) => React.ReactNode;
  sortable?: boolean;
  className?: string;
}

export interface DataTableProps<T> {
  columns: Column<T>[];
  data: T[];
  loading?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  onRowClick?: (row: T) => void;
  page?: number;
  limit?: number;
  total?: number;
  onPageChange?: (newPage: number) => void;
  className?: string;
}

export function DataTable<T extends Record<string, any>>({
  columns,
  data,
  loading = false,
  emptyTitle = "No records found",
  emptyDescription = "There are no matching items to display.",
  onRowClick,
  page,
  limit,
  total,
  onPageChange,
  className,
}: DataTableProps<T>) {
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortAsc, setSortAsc] = useState<boolean>(true);

  const handleSort = (key: string) => {
    if (sortKey === key) {
      setSortAsc(!sortAsc);
    } else {
      setSortKey(key);
      setSortAsc(true);
    }
  };

  const sortedData = React.useMemo(() => {
    if (!sortKey) return data;
    return [...data].sort((a, b) => {
      const aVal = a[sortKey];
      const bVal = b[sortKey];
      if (aVal === bVal) return 0;
      if (aVal === null || aVal === undefined) return 1;
      if (bVal === null || bVal === undefined) return -1;
      if (typeof aVal === "number" && typeof bVal === "number") {
        return sortAsc ? aVal - bVal : bVal - aVal;
      }
      return sortAsc
        ? String(aVal).localeCompare(String(bVal))
        : String(bVal).localeCompare(String(aVal));
    });
  }, [data, sortKey, sortAsc]);

  if (loading) {
    return <TableSkeleton rows={limit || 5} cols={columns.length} />;
  }

  if (!data || data.length === 0) {
    return <EmptyState title={emptyTitle} description={emptyDescription} />;
  }

  const totalPages = total && limit ? Math.ceil(total / limit) : 1;

  return (
    <div className={clsx("w-full flex flex-col gap-3", className)}>
      {/* Desktop view: Row-cards */}
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full text-left border-separate border-spacing-y-2">
          <thead>
            <tr>
              {columns.map((col) => (
                <th
                  key={col.key}
                  onClick={() => col.sortable && handleSort(col.key)}
                  className={clsx(
                    "py-2 px-4 text-xs font-bold tracking-wider uppercase text-muted select-none",
                    col.sortable && "cursor-pointer hover:text-ink",
                    col.className
                  )}
                >
                  <div className="flex items-center gap-1.5">
                    <span>{col.header}</span>
                    {col.sortable && sortKey === col.key && (
                      <span className="text-purple">
                        {sortAsc ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                      </span>
                    )}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sortedData.map((row, idx) => (
              <tr
                key={row.id || idx}
                onClick={() => onRowClick && onRowClick(row)}
                className={clsx(
                  "bg-surface dark:bg-surface border-[1.5px] border-border dark:border-border-card rounded-[14px] shadow-xs transition-all duration-150 hover:-translate-y-[1px]",
                  onRowClick ? "cursor-pointer hover:border-purple/60" : ""
                )}
              >
                {columns.map((col, cIdx) => (
                  <td
                    key={col.key}
                    className={clsx(
                      "py-3.5 px-4 text-sm text-ink dark:text-ink border-y-[1.5px] border-border dark:border-border-card",
                      cIdx === 0 && "rounded-l-[14px] border-l-[1.5px]",
                      cIdx === columns.length - 1 && "rounded-r-[14px] border-r-[1.5px]",
                      col.className
                    )}
                  >
                    {col.render ? col.render(row) : row[col.key] ?? "—"}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile view: Stacked cards */}
      <div className="md:hidden space-y-3">
        {sortedData.map((row, idx) => (
          <div
            key={row.id || idx}
            onClick={() => onRowClick && onRowClick(row)}
            className={clsx(
              "p-4 rounded-[16px] bg-surface dark:bg-surface border-[1.5px] border-border dark:border-border-card shadow-xs space-y-2.5 transition-all duration-150 active:scale-[0.99]",
              onRowClick && "cursor-pointer"
            )}
          >
            {columns.map((col) => (
              <div key={col.key} className="flex items-center justify-between text-xs">
                <span className="font-bold text-muted uppercase tracking-wider">
                  {col.header}
                </span>
                <div className="text-right text-sm font-medium text-ink">
                  {col.render ? col.render(row) : row[col.key] ?? "—"}
                </div>
              </div>
            ))}
          </div>
        ))}
      </div>

      {page !== undefined && total !== undefined && limit !== undefined && totalPages > 1 && (
        <div className="flex items-center justify-between px-4 py-3 rounded-[14px] bg-surface dark:bg-surface border-[1.5px] border-border dark:border-border-card text-xs text-muted">
          <div className="tabular-nums font-medium">
            Showing {(page - 1) * limit + 1} to {Math.min(page * limit, total)} of {total}
          </div>
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => onPageChange && onPageChange(page - 1)}
              disabled={page <= 1}
              aria-label="Previous page"
              className="p-1.5 rounded-full hover:bg-black/5 dark:hover:bg-white/5 border-[1.5px] border-border dark:border-border-card disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="px-2 font-bold tabular-nums text-ink">
              {page} / {totalPages}
            </span>
            <button
              onClick={() => onPageChange && onPageChange(page + 1)}
              disabled={page >= totalPages}
              aria-label="Next page"
              className="p-1.5 rounded-full hover:bg-black/5 dark:hover:bg-white/5 border-[1.5px] border-border dark:border-border-card disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
