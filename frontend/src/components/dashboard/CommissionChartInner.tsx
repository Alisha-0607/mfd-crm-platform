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
        <XAxis dataKey="name" stroke="#6B6B7B" fontSize={11} tickLine={false} axisLine={false} />
        <YAxis stroke="#6B6B7B" fontSize={10} tickLine={false} axisLine={false} />
        <Tooltip
          formatter={(v: any) => [formatCurrency(Number(v)), "Amount"]}
          contentStyle={{
            backgroundColor: "#FFFFFF",
            borderColor: "#111111",
            borderWidth: "1.5px",
            borderRadius: "14px",
            color: "#111111",
            fontSize: "12px",
            fontWeight: "bold",
          }}
        />
        <Bar dataKey="amount" fill="#7B5CFA" radius={[8, 8, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}
