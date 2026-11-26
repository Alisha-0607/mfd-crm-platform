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
      {/* Desktop view: Hairline rows */}
      <div className="hidden md:block overflow-x-auto rounded-[24px] border border-line bg-paper dark:bg-paper shadow-card">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-line bg-sand/30">
              {columns.map((col) => (
                <th
                  key={col.key}
                  onClick={() => col.sortable && handleSort(col.key)}
                  className={clsx(
                    "py-3.5 px-4 text-xs font-semibold tracking-[0.1em] uppercase text-muted select-none",
                    col.sortable && "cursor-pointer hover:text-ink",
                    col.className
                  )}
                >
                  <div className="flex items-center gap-1.5">
                    <span>{col.header}</span>
                    {col.sortable && sortKey === col.key && (
                      <span className="text-poppy">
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
          <tbody className="divide-y divide-line">
            {sortedData.map((row, idx) => (
              <tr
                key={row.id || idx}
                onClick={() => onRowClick && onRowClick(row)}
                className={clsx(
                  "transition-colors duration-150 hover:bg-sand/30",
                  onRowClick && "cursor-pointer"
                )}
              >
                {columns.map((col) => (
                  <td
                    key={col.key}
                    className={clsx(
                      "py-3.5 px-4 text-sm text-ink tabular-nums",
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
              "p-5 rounded-[24px] bg-paper dark:bg-paper border border-line shadow-card space-y-2.5 transition-all duration-150 active:scale-[0.99]",
              onRowClick && "cursor-pointer"
            )}
          >
            {columns.map((col) => (
              <div key={col.key} className="flex items-center justify-between text-xs">
                <span className="font-semibold text-muted uppercase tracking-[0.1em]">
                  {col.header}
                </span>
                <div className="text-right text-sm font-medium text-ink tabular-nums">
                  {col.render ? col.render(row) : row[col.key] ?? "—"}
                </div>
              </div>
            ))}
          </div>
        ))}
      </div>

      {page !== undefined && total !== undefined && limit !== undefined && totalPages > 1 && (
        <div className="flex items-center justify-between px-4 py-3 rounded-full bg-paper dark:bg-paper border border-line text-xs text-muted shadow-card">
          <div className="tabular-nums font-medium">
            Showing {(page - 1) * limit + 1} to {Math.min(page * limit, total)} of {total}
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onPageChange && onPageChange(page - 1)}
              disabled={page <= 1}
              aria-label="Previous page"
              className="p-1.5 rounded-full hover:bg-sand/40 border border-line disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="px-2 font-semibold tabular-nums text-ink">
              {page} / {totalPages}
            </span>
            <button
              type="button"
              onClick={() => onPageChange && onPageChange(page + 1)}
              disabled={page >= totalPages}
              aria-label="Next page"
              className="p-1.5 rounded-full hover:bg-sand/40 border border-line disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
