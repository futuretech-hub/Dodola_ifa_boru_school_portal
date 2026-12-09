"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type TurnstileWidgetProps = {
  action: string;
  onTokenChange: (token: string) => void;
  /** Shown above the box; defaults to a generic human-verification label. */
  label?: string;
  /**
   * Bump this number to clear the box and require a fresh click. A Turnstile token
   * is single use, so after one is spent on the server the visitor must tick again.
   */
  resetSignal?: number;
};

type TurnstileApi = {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string;
      action?: string;
      appearance?: "always" | "execute" | "interaction-only";
      execution?: "render" | "execute";
      size?: "normal" | "compact" | "flexible";
      theme?: "light" | "dark" | "auto";
      callback: (token: string) => void;
      "expired-callback": () => void;
      "error-callback": () => void;
    },
  ) => string;
  execute: (container: string | HTMLElement, options?: { action?: string }) => void;
  remove: (widgetId: string) => void;
  reset: (widgetId?: string) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

type Phase = "idle" | "checking" | "verified" | "error";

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

function CheckIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="turnstile-check-icon">
      <path d="m4 12.5 5 5L20 6.5" fill="none" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * A deliberate "I am human" box.
 *
 * Turnstile's widget mode lives on the sitekey in the Cloudflare dashboard, not in
 * this component, so a Managed or Non-Interactive widget can solve silently and a
 * visitor never sees a checkbox. `appearance` and `execution` cannot force a
 * checkbox in those modes.
 *
 * So the click is owned here: nothing is sent to Cloudflare until the visitor
 * presses the box, and the challenge then runs on that click. Trusted visitors get
 * an instant tick, suspicious ones get Cloudflare's own prompt in the same frame.
 * For a guaranteed Cloudflare checkbox, set the dashboard widget to Managed.
 *
 * Execution is "render" (not "execute") on purpose: with "execute" Cloudflare
 * mounts the widget but waits for an explicit turnstile.execute() call, which would
 * leave every click spinning forever.
 */
export function TurnstileWidget({
  action,
  onTokenChange,
  label = "Verify you are human",
  resetSignal = 0,
}: TurnstileWidgetProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const widgetIdRef = useRef<string | null>(null);
  const onTokenChangeRef = useRef(onTokenChange);
  const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  const [phase, setPhase] = useState<Phase>("idle");
  const [widgetVisible, setWidgetVisible] = useState(false);
  const [errorText, setErrorText] = useState("");

  // Keep the latest callback without re-rendering the widget on every parent render.
  useEffect(() => {
    onTokenChangeRef.current = onTokenChange;
  }, [onTokenChange]);

  /** Tears the widget down so the next click builds a fresh challenge. */
  const teardown = useCallback(() => {
    if (widgetIdRef.current && window.turnstile) {
      try {
        window.turnstile.remove(widgetIdRef.current);
      } catch {
        // The widget may already be gone; nothing to clean up.
      }
    }
    widgetIdRef.current = null;
    setWidgetVisible(false);
  }, []);

  const startChallenge = useCallback(async () => {
    if (!siteKey || !containerRef.current) return;
    onTokenChangeRef.current("");
    setErrorText("");

    // A previous challenge is still mounted (retry after an error, or the token
    // expired). Reset it in place so Cloudflare runs the challenge again.
    if (widgetIdRef.current && window.turnstile) {
      setPhase("checking");
      try {
        window.turnstile.reset(widgetIdRef.current);
        return;
      } catch {
        teardown();
      }
    }

    setWidgetVisible(true);
    setPhase("checking");
    try {
      await loadTurnstileScript();
      if (!window.turnstile || !containerRef.current) throw new Error("Turnstile did not initialise.");
      widgetIdRef.current = window.turnstile.render(containerRef.current, {
        sitekey: siteKey,
        action,
        appearance: "always",
        execution: "render",
        callback: (token: string) => {
          onTokenChangeRef.current(token);
          setPhase("verified");
        },
        "expired-callback": () => {
          onTokenChangeRef.current("");
          setPhase("idle");
          setErrorText("Verification expired. Please click the box again.");
        },
        "error-callback": () => {
          onTokenChangeRef.current("");
          setPhase("error");
          setErrorText("Verification failed. Click the box to try again.");
        },
      });
    } catch {
      teardown();
      setPhase("error");
      setErrorText("Verification could not load. Check your connection and try again.");
    }
  }, [action, siteKey, teardown]);

  // A spent token cannot be reused, so the parent bumps resetSignal after each
  // submit attempt and the visitor sees an unticked box again.
  const lastResetSignal = useRef(resetSignal);
  useEffect(() => {
    if (lastResetSignal.current === resetSignal) return;
    lastResetSignal.current = resetSignal;
    teardown();
    setPhase("idle");
    setErrorText("");
    onTokenChangeRef.current("");
  }, [resetSignal, teardown]);

  useEffect(() => {
    return () => {
      if (widgetIdRef.current && window.turnstile) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {
          // Unmount cleanup is best effort.
        }
      }
      widgetIdRef.current = null;
      onTokenChangeRef.current("");
    };
  }, []);

  if (!siteKey) {
    return <p className="turnstile-config-warning">Human verification is not configured yet.</p>;
  }

  const verified = phase === "verified";

  return (
    <div className="turnstile-block">
      <button
        type="button"
        className={`turnstile-box${verified ? " is-verified" : ""}${phase === "error" ? " is-error" : ""}`}
        onClick={() => {
          if (verified || phase === "checking") return;
          void startChallenge();
        }}
        aria-describedby={errorText ? "turnstile-error" : undefined}
        aria-pressed={verified}
        aria-busy={phase === "checking"}
      >
        <span className="turnstile-check" aria-hidden="true">
          {verified ? <CheckIcon /> : phase === "checking" ? <span className="turnstile-spinner" /> : null}
        </span>
        <span className="turnstile-box-label">{verified ? "Verified — you are human" : label}</span>
        <span className="turnstile-brand" aria-hidden="true">
          <span className="turnstile-brand-mark" />
          Cloudflare
        </span>
      </button>

      {/* Cloudflare injects its widget here. It stays collapsed until the visitor
          clicks, so the form does not reserve a mystery gap. */}
      <div className={`turnstile-shell${widgetVisible ? " is-active" : ""}`} ref={containerRef} />

      {errorText && (
        <p className="turnstile-config-warning" id="turnstile-error" role="status">
          {errorText}
        </p>
      )}
    </div>
  );
}
