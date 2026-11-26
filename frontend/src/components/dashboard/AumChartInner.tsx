"use client";

import React from "react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
} from "recharts";

interface AumChartProps {
  data: Array<{ month: string; aum: number }>;
  formatCurrency: (val: number) => string;
}

export default function AumChartInner({ data, formatCurrency }: AumChartProps) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={data} margin={{ top: 5, right: 10, left: -20, bottom: 0 }}>
        <defs>
          <linearGradient id="aumGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor="var(--accent)" stopOpacity={0.4} />
            <stop offset="95%" stopColor="var(--cerulean-deep)" stopOpacity={0.0} />
          </linearGradient>
        </defs>
        <XAxis dataKey="month" stroke="var(--muted)" fontSize={11} tickLine={false} axisLine={false} />
        <YAxis hide />
        <Tooltip
          formatter={(val: any) => [formatCurrency(Number(val)), "AUM"]}
          contentStyle={{
            backgroundColor: "var(--paper)",
            borderColor: "var(--line)",
            borderWidth: "1px",
            borderRadius: "14px",
            color: "var(--ink)",
            fontSize: "12px",
            fontWeight: "600",
            boxShadow: "var(--shadow-card)",
          }}
        />
        <Area type="monotone" dataKey="aum" stroke="var(--accent)" strokeWidth={2.5} fillOpacity={1} fill="url(#aumGrad)" />
      </AreaChart>
    </ResponsiveContainer>
  );
}
