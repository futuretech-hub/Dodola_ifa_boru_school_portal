"use client";

import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

/**
 * Subject performance bar chart built from the student's published
 * grade_records (best/latest score per subject, normalised to %).
 * Colours follow the portal palette: navy bars, gold for the top subject.
 */

export type SubjectScore = { subject: string; percent: number };

type PerformanceChartProps = {
  scores: SubjectScore[];
};

function ChartTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: { value?: number | string }[];
  label?: string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="chart-tooltip">
      <strong>{label}</strong>
      <span>{payload[0].value}%</span>
    </div>
  );
}

export default function PerformanceChart({ scores }: PerformanceChartProps) {
  if (!scores.length) {
    return <p className="empty-dashboard-state">Your subject results will appear here once teachers publish grades.</p>;
  }

  const topPercent = Math.max(...scores.map((score) => score.percent));

  return (
    <div className="performance-chart" role="img" aria-label={`Subject performance chart. Best subject score is ${topPercent} percent.`}>
      <ResponsiveContainer width="100%" height={260}>
        <BarChart data={scores} margin={{ top: 8, right: 12, bottom: 0, left: -18 }} barCategoryGap="28%">
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(11, 99, 216, 0.14)" />
          <XAxis
            dataKey="subject"
            tick={{ fontSize: 11, fill: "currentColor" }}
            axisLine={false}
            tickLine={false}
            interval={0}
            angle={scores.length > 4 ? -18 : 0}
            textAnchor={scores.length > 4 ? "end" : "middle"}
            height={scores.length > 4 ? 52 : 30}
          />
          <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: "currentColor" }} axisLine={false} tickLine={false} tickFormatter={(value: number) => `${value}%`} />
          <Tooltip content={<ChartTooltip />} cursor={{ fill: "rgba(11, 99, 216, 0.06)" }} />
          <Bar dataKey="percent" radius={[8, 8, 0, 0]} maxBarSize={44}>
            {scores.map((score) => (
              <Cell key={score.subject} fill={score.percent === topPercent ? "#d98c00" : "#0b63d8"} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
