"use client";

import React from "react";
import { ResponsiveContainer, PieChart, Pie, Cell, Tooltip } from "recharts";
import { formatRupees } from "@/lib/portalUtils";

// Design token palette hues for charts
const ALLOCATION_PALETTE = [
  "#1F7A87", // teal
  "#5F86B5", // cerulean deep
  "#F28C28", // tangerine
  "#8FA05A", // sage
  "#D7261E", // poppy
  "#E8B923", // gold
  "#F29CC0", // pink
  "#5C1118", // wine
];

interface AllocationChartProps {
  data: Array<{
    scheme_name: string;
    value: number;
    weight_pct: number;
  }>;
}

export const AllocationChart: React.FC<AllocationChartProps> = ({ data }) => {
  if (!data || data.length === 0) return null;

  const chartData = data.map((item, idx) => ({
    name: item.scheme_name,
    value: item.value,
    weight: item.weight_pct,
    color: ALLOCATION_PALETTE[idx % ALLOCATION_PALETTE.length],
  }));

  return (
    <div className="w-full flex flex-col md:flex-row items-center gap-6">
      {/* Donut Chart */}
      <div className="w-48 h-48 sm:w-56 sm:h-56 shrink-0 relative flex items-center justify-center">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={chartData}
              innerRadius={55}
              outerRadius={80}
              paddingAngle={3}
              dataKey="value"
              stroke="var(--paper)"
              strokeWidth={2}
            >
              {chartData.map((entry, index) => (
                <Cell key={`cell-${index}`} fill={entry.color} />
              ))}
            </Pie>
            <Tooltip
              formatter={(val: any, name: any, item: any) => [
                `${formatRupees(Number(val))} (${item.payload.weight}%)`,
                String(name),
              ]}
              contentStyle={{
                backgroundColor: "var(--paper)",
                borderColor: "var(--line)",
                borderRadius: "14px",
                color: "var(--ink)",
                fontSize: "12px",
                fontWeight: "600",
                boxShadow: "var(--shadow-card)",
              }}
            />
          </PieChart>
        </ResponsiveContainer>
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
          <span className="text-[10px] font-mono uppercase tracking-widest text-muted">Holdings</span>
          <span className="font-display text-xl text-ink leading-tight">{data.length}</span>
        </div>
      </div>

      {/* Allocation breakdown list */}
      <div className="flex-1 w-full space-y-2.5">
        {chartData.map((item, idx) => (
          <div
            key={idx}
            className="flex items-center justify-between p-2 rounded-xl bg-sand/30 hover:bg-sand/60 transition-colors text-xs"
          >
            <div className="flex items-center gap-2.5 min-w-0 pr-2">
              <span
                className="w-3 h-3 rounded-full shrink-0 shadow-xs"
                style={{ backgroundColor: item.color }}
              />
              <span className="font-medium text-ink truncate font-body">
                {item.name}
              </span>
            </div>
            <div className="text-right shrink-0">
              <span className="font-mono font-semibold text-ink">
                {formatRupees(item.value)}
              </span>
              <span className="text-[11px] font-mono text-muted ml-2">
                {item.weight}%
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
