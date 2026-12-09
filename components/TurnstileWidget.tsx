"use client";

import { useCallback, useEffect, useRef } from "react";

type TurnstileWidgetProps = {
  action: string;
  onTokenChange: (token: string) => void;
  /**
   * Bump this number to re-run the challenge silently. A Turnstile token is single
   * use, so once the server has spent one the widget must fetch a fresh token
   * before the next attempt. Nothing is shown to the visitor for this.
   */
  resetSignal?: number;
};

type TurnstileApi = {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string;
      action?: string;
      callback: (token: string) => void;
      "expired-callback": () => void;
      "error-callback": () => void;
    },
  ) => string;
  reset: (widgetId?: string) => void;
  remove: (widgetId: string) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

let turnstileScriptPromise: Promise<void> | null = null;

function loadTurnstileScript() {
  if (turnstileScriptPromise) return turnstileScriptPromise;
  turnstileScriptPromise = new Promise((resolve, reject) => {
    const existingScript = document.querySelector<HTMLScriptElement>('script[data-turnstile-script="true"]');
    if (existingScript) {
      if (window.turnstile) resolve();
      else {
        existingScript.addEventListener("load", () => resolve(), { once: true });
        existingScript.addEventListener("error", () => reject(new Error("Turnstile could not load.")), { once: true });
      }
      return;
    }

    const script = document.createElement("script");
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async = true;
    script.defer = true;
    script.dataset.turnstileScript = "true";
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Turnstile could not load."));
    document.head.appendChild(script);
  });
  return turnstileScriptPromise;
}

/**
 * Cloudflare Turnstile, fully automatic.
 *
 * The widget renders itself as soon as its form appears and solves the challenge
 * on its own — the portal draws no box and asks the visitor to click nothing.
 * Cloudflare decides what to show: in Managed mode a trusted visitor gets a silent
 * pass, and a suspicious one gets Cloudflare's own prompt inside this frame.
 *
 * The token is single use, so `resetSignal` quietly re-runs the challenge after a
 * spent token instead of letting the next attempt fail with a duplicate.
 */
export function TurnstileWidget({ action, onTokenChange, resetSignal = 0 }: TurnstileWidgetProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const widgetIdRef = useRef<string | null>(null);
  const onTokenChangeRef = useRef(onTokenChange);
  const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;

  // Keep the newest callback without tearing the widget down on every parent render.
  useEffect(() => {
    onTokenChangeRef.current = onTokenChange;
  }, [onTokenChange]);

  /** Mounts the widget once; resolves to the new widget id when it did. */
  const mountWidget = useCallback(async () => {
    if (!siteKey || widgetIdRef.current || !containerRef.current) return;
    try {
      await loadTurnstileScript();
      if (!containerRef.current || !window.turnstile || widgetIdRef.current) return;
      widgetIdRef.current = window.turnstile.render(containerRef.current, {
        sitekey: siteKey,
        action,
        callback: (token: string) => onTokenChangeRef.current(token),
        "expired-callback": () => onTokenChangeRef.current(""),
        "error-callback": () => onTokenChangeRef.current(""),
      });
    } catch {
      onTokenChangeRef.current("");
    }
  }, [action, siteKey]);

  useEffect(() => {
    let cancelled = false;
    if (!cancelled) void mountWidget();

    return () => {
      cancelled = true;
      if (widgetIdRef.current && window.turnstile) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {
          // The widget may already be gone.
        }
        widgetIdRef.current = null;
      }
      onTokenChangeRef.current("");
    };
  }, [mountWidget]);

  // A spent token cannot be replayed, so ask Cloudflare for a new one quietly.
  const lastResetSignal = useRef(resetSignal);
  useEffect(() => {
    if (lastResetSignal.current === resetSignal) return;
    lastResetSignal.current = resetSignal;
    onTokenChangeRef.current("");
    if (widgetIdRef.current && window.turnstile) {
      try {
        window.turnstile.reset(widgetIdRef.current);
        return;
      } catch {
        // Fall through to a fresh mount.
      }
    }
    widgetIdRef.current = null;
    void mountWidget();
  }, [resetSignal, mountWidget]);

  if (!siteKey) {
    return <p className="turnstile-config-warning">Human verification is not configured yet.</p>;
  }

  return <div className="turnstile-shell" ref={containerRef} aria-label="Human verification" />;
}
