"use client";

/**
 * Compact dashboard statistic card. Extends the portal's existing
 * dashboard-stat-card look with an optional progress bar and status line.
 */

type StatCardProps = {
  icon: string;
  label: string;
  value: string;
  hint: string;
  /** 0–100 progress shown as a gold/blue bar under the value. */
  progress?: number;
  accent?: boolean;
  onClick?: () => void;
};

export default function StatCard({ icon, label, value, hint, progress, accent = false, onClick }: StatCardProps) {
  const content = (
    <>
      <span className={`stat-icon${accent ? "" : " stat-icon-light"}`}>{icon}</span>
      <span className="stat-label">{label}</span>
      <strong>{value}</strong>
      {typeof progress === "number" && (
        <span className="stat-progress" aria-hidden="true">
          <span style={{ width: `${Math.max(0, Math.min(100, progress))}%` }} />
        </span>
      )}
      <span>{hint}</span>
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        className={`dashboard-stat-card stat-card-button${accent ? " dashboard-stat-card-accent" : ""}`}
        onClick={onClick}
      >
        {content}
      </button>
    );
  }

  return <article className={`dashboard-stat-card${accent ? " dashboard-stat-card-accent" : ""}`}>{content}</article>;
}
