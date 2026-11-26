import React from "react";
import clsx from "clsx";

export interface RowTableColumn<T> {
  key: string;
  header: string;
  render?: (row: T) => React.ReactNode;
  className?: string;
}

export interface RowTableProps<T> {
  columns: RowTableColumn<T>[];
  data: T[];
  onRowClick?: (row: T) => void;
  className?: string;
  emptyText?: string;
}

/**
 * RowTable: Hairline rows, no boxed rows.
 */
export function RowTable<T extends Record<string, any>>({
  columns,
  data,
  onRowClick,
  className,
  emptyText = "No items to display.",
}: RowTableProps<T>) {
  if (!data || data.length === 0) {
    return (
      <div className="py-8 text-center text-sm text-muted">
        {emptyText}
      </div>
    );
  }

  return (
    <div className={clsx("w-full", className)}>
      {/* Mobile stacked cards */}
      <div className="sm:hidden space-y-2.5">
        {data.map((row, idx) => (
          <div
            key={row.id || idx}
            onClick={() => onRowClick && onRowClick(row)}
            className={clsx(
              "p-4 rounded-[20px] bg-paper dark:bg-paper border border-line transition-colors shadow-card",
              onRowClick && "cursor-pointer hover:bg-sand/30"
            )}
          >
            <div className="space-y-2">
              {columns.map((col) => (
                <div key={col.key} className="flex items-center justify-between gap-3 text-xs">
                  <span className="text-muted font-medium uppercase tracking-wider">{col.header}</span>
                  <div className="text-ink font-medium tabular-nums text-right">
                    {col.render ? col.render(row) : row[col.key] ?? "—"}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>

      {/* Desktop hairline table */}
      <div className="hidden sm:block w-full overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-line">
              {columns.map((col) => (
                <th
                  key={col.key}
                  className={clsx(
                    "py-3 px-4 text-xs font-semibold text-muted uppercase tracking-[0.1em]",
                    col.className
                  )}
                >
                  {col.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {data.map((row, idx) => (
              <tr
                key={row.id || idx}
                onClick={() => onRowClick && onRowClick(row)}
                className={clsx(
                  "group transition-colors duration-150 hover:bg-sand/30",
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
    </div>
  );
}
