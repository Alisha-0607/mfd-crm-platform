"use client";

import React from "react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
} from "recharts";

interface CommissionChartProps {
  data: Array<{ name: string; amount: number }>;
  formatCurrency: (val: number) => string;
}

export default function CommissionChartInner({ data, formatCurrency }: CommissionChartProps) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
        <XAxis dataKey="name" stroke="#6B5F58" fontSize={11} tickLine={false} axisLine={false} />
        <YAxis stroke="#6B5F58" fontSize={10} tickLine={false} axisLine={false} />
        <Tooltip
          formatter={(v: any) => [formatCurrency(Number(v)), "Amount"]}
          contentStyle={{
            backgroundColor: "var(--surface)",
            borderColor: "var(--line)",
            borderWidth: "1px",
            borderRadius: "14px",
            color: "var(--ink)",
            fontSize: "12px",
            fontWeight: "600",
          }}
        />
        <Bar dataKey="amount" fill="var(--accent, #5C1118)" radius={[8, 8, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}
