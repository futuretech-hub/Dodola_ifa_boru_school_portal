"use client";

import type { PortalNavItem } from "@/components/PortalShell";

/**
 * Mobile bottom navigation (shown only on small screens, where the sidebar
 * becomes a drawer). Mirrors the sidebar items so every section stays one
 * tap away with a comfortable touch target.
 */

type MobileBottomNavProps = {
  items: PortalNavItem[];
  activeId: string;
  onSelect: (id: string) => void;
};

export default function MobileBottomNav({ items, activeId, onSelect }: MobileBottomNavProps) {
  return (
    <nav className="mobile-bottom-nav no-print" aria-label="Student portal quick navigation">
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          className={activeId === item.id ? "is-active" : ""}
          aria-current={activeId === item.id ? "page" : undefined}
          onClick={() => onSelect(item.id)}
        >
          <span className="mobile-bottom-nav-icon" aria-hidden="true">{item.icon}</span>
          <span className="mobile-bottom-nav-label">{item.label}</span>
          {item.badge ? <span className="mobile-bottom-nav-badge">{item.badge}</span> : null}
        </button>
      ))}
    </nav>
  );
}
