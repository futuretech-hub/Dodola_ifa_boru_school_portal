"use client";

import type { ReactNode } from "react";

/**
 * Small form primitives shared by the landing page and the recovery page.
 *
 * They live in one place so the two screens keep identical markup and styling
 * without either page importing the other.
 */

export function UserIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="field-icon">
      <circle cx="12" cy="7" r="3.25" />
      <path d="M5.5 20c.45-3.75 2.48-5.7 6.5-5.7s6.05 1.95 6.5 5.7" />
    </svg>
  );
}

export function LockIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="field-icon">
      <rect x="5.25" y="10" width="13.5" height="10" rx="2" />
      <path d="M8.25 10V7.3a3.75 3.75 0 0 1 7.5 0V10" />
    </svg>
  );
}

export function MailIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="field-icon">
      <rect x="3" y="5.5" width="18" height="13" rx="2.5" />
      <path d="m4 7 8 6 8-6" />
    </svg>
  );
}

export function EyeIcon({ hidden = false }: { hidden?: boolean }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="visibility-icon">
      {hidden ? (
        <>
          <path d="m4 4 16 16" />
          <path d="M9.7 9.7a3.25 3.25 0 0 0 4.6 4.6" />
          <path d="M6.1 6.8C3.9 8.25 2.65 10 2.65 12c0 3.1 4.2 6.7 9.35 6.7 1.6 0 3.05-.35 4.3-.92" />
          <path d="M13.3 5.38A11.4 11.4 0 0 1 21.35 12c0 1.2-.65 2.42-1.72 3.55" />
        </>
      ) : (
        <>
          <path d="M2.65 12c1.45-3.1 4.2-5.7 9.35-5.7s7.9 2.6 9.35 5.7c-1.45 3.1-4.2 5.7-9.35 5.7S4.1 15.1 2.65 12Z" />
          <circle cx="12" cy="12" r="2.5" />
        </>
      )}
    </svg>
  );
}

export function FieldShell({ children }: { children: ReactNode }) {
  return <div className="field-shell">{children}</div>;
}
