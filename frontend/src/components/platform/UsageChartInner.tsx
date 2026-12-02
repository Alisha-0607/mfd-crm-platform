"use client";

import React from "react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  CartesianGrid,
} from "recharts";
import { FirmUsageItem } from "@/types";

interface UsageChartInnerProps {
  data: FirmUsageItem[];
}

export default function UsageChartInner({ data }: UsageChartInnerProps) {
  const chartData = data.map((item) => ({
    name: item.firm_name.length > 14 ? item.firm_name.slice(0, 12) + "…" : item.firm_name,
    fullName: item.firm_name,
    "API Calls": item.api_calls,
    "AI Calls": item.ai_calls,
    Imports: item.imports,
    "Active Advisors": item.active_users,
  }));

  if (chartData.length === 0) {
    return (
      <div className="h-full flex items-center justify-center text-muted font-mono text-xs uppercase tracking-wider">
        No usage telemetry recorded
      </div>
    );
  }

  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart
        data={chartData}
        margin={{ top: 20, right: 20, left: -10, bottom: 25 }}
        barGap={4}
      >
        <CartesianGrid
          strokeDasharray="3 3"
          stroke="var(--line)"
          vertical={false}
          opacity={0.7}
        />
        <XAxis
          dataKey="name"
          stroke="var(--muted)"
          fontSize={11}
          fontFamily="var(--font-mono)"
          tickLine={false}
          axisLine={{ stroke: "var(--line)" }}
        />
        <YAxis
          stroke="var(--muted)"
          fontSize={11}
          fontFamily="var(--font-mono)"
          tickLine={false}
          axisLine={false}
          allowDecimals={false}
        />
        <Tooltip
          cursor={{ fill: "var(--sand)", opacity: 0.3 }}
          content={({ active, payload, label }) => {
            if (active && payload && payload.length) {
              const full = payload[0]?.payload?.fullName || label;
              return (
                <div className="rounded-[16px] border border-line bg-paper p-3 shadow-modal text-xs">
                  <p className="font-display uppercase text-sm text-ink mb-1.5">{full}</p>
                  <div className="space-y-1 font-mono">
                    {payload.map((entry: any) => (
                      <div
                        key={entry.name}
                        className="flex items-center justify-between gap-4 text-[11px]"
                      >
                        <span className="flex items-center gap-1.5 text-muted">
                          <span
                            className="w-2 h-2 rounded-full inline-block"
                            style={{ backgroundColor: entry.color }}
                          />
                          {entry.name}:
                        </span>
                        <span className="font-semibold text-ink tabular-nums">
                          {entry.value}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              );
            }
            return null;
          }}
        />
        <Legend
          verticalAlign="top"
          align="right"
          iconType="circle"
          wrapperStyle={{
            paddingBottom: "12px",
            fontSize: "11px",
            fontFamily: "var(--font-mono)",
            textTransform: "uppercase",
            letterSpacing: "0.05em",
          }}
        />
        <Bar
          dataKey="API Calls"
          fill="#1F7A87"
          radius={[6, 6, 0, 0]}
          maxBarSize={40}
        />
        <Bar
          dataKey="AI Calls"
          fill="#D7261E"
          radius={[6, 6, 0, 0]}
          maxBarSize={40}
        />
        <Bar
          dataKey="Imports"
          fill="#F28C28"
          radius={[6, 6, 0, 0]}
          maxBarSize={40}
        />
      </BarChart>
    </ResponsiveContainer>
  );
}
