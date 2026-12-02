"use client";

import dynamic from "next/dynamic";
import { Skeleton } from "@/components/ui/Skeleton";
import { FirmUsageItem } from "@/types";

export interface UsageChartProps {
  data: FirmUsageItem[];
}

export const UsageChart = dynamic<UsageChartProps>(
  () => import("./UsageChartInner"),
  {
    ssr: false,
    loading: () => <Skeleton className="h-full w-full rounded-[24px]" />,
  }
);
