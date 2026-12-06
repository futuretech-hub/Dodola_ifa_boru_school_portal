"use client";

import { useEffect, useRef } from "react";

type PortalDialogProps = {
  open: boolean;
  title: string;
  description?: string;
  children?: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: "default" | "danger";
  onConfirm?: () => void;
  onCancel: () => void;
};

export function PortalDialog({ open, title, description, children, confirmLabel = "Confirm", cancelLabel = "Cancel", tone = "default", onConfirm, onCancel }: PortalDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") onCancel(); };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onCancel]);
  return (
    <dialog ref={dialogRef} className="portal-dialog" onCancel={onCancel}>
      <div className="portal-dialog-card">
        <div className="portal-dialog-heading"><div><p className="dashboard-eyebrow">School portal</p><h2>{title}</h2>{description && <p>{description}</p>}</div><button className="dialog-close-button" type="button" aria-label="Close dialog" onClick={onCancel}>×</button></div>
        {children}
        {onConfirm && <div className="portal-dialog-actions"><button className="dashboard-outline-button" type="button" onClick={onCancel}>{cancelLabel}</button><button className={`dashboard-button${tone === "danger" ? " danger-button" : ""}`} type="button" onClick={onConfirm}>{confirmLabel}</button></div>}
      </div>
    </dialog>
  );
}
