"use client";

import { useEffect, useState } from "react";
import { getOfflineMutationCount, registerOfflineSyncEvents } from "@/lib/offline-sync";

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

export function PwaTools() {
  const [installEvent, setInstallEvent] = useState<InstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [online, setOnline] = useState(() => typeof navigator === "undefined" ? true : navigator.onLine);
  const [pending, setPending] = useState(0);

  useEffect(() => {
    void navigator.serviceWorker?.register("/sw.js", { scope: "/" });
    const onInstallAvailable = (event: Event) => { event.preventDefault(); setInstallEvent(event as InstallPromptEvent); };
    const onInstalled = () => { setInstalled(true); setInstallEvent(null); };
    const refreshQueue = () => { void getOfflineMutationCount().then(setPending); };
    const requestSync = () => { window.dispatchEvent(new CustomEvent("dodola-offline-sync")); refreshQueue(); };
    window.addEventListener("beforeinstallprompt", onInstallAvailable);
    window.addEventListener("appinstalled", onInstalled);
    const onOnline = () => { setOnline(true); requestSync(); };
    const onOffline = () => setOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    const unregisterSyncEvents = registerOfflineSyncEvents(refreshQueue);
    refreshQueue();
    return () => {
      window.removeEventListener("beforeinstallprompt", onInstallAvailable);
      window.removeEventListener("appinstalled", onInstalled);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      unregisterSyncEvents();
    };
  }, []);

  const install = async () => {
    if (!installEvent) return;
    await installEvent.prompt();
    const choice = await installEvent.userChoice;
    if (choice.outcome === "accepted") setInstallEvent(null);
  };

  return <>
    {!online && <div className="pwa-network-status is-offline" role="status"><span aria-hidden="true">◌</span> Offline mode — changes will sync when connected</div>}
    {online && pending > 0 && <div className="pwa-network-status is-syncing" role="status"><span aria-hidden="true">↻</span> Syncing {pending} offline change{pending === 1 ? "" : "s"}…</div>}
    {!installEvent || installed || dismissed ? null : <aside className="pwa-install-suggestion" aria-label="Install school portal">
      <button className="pwa-install-dismiss" type="button" aria-label="Dismiss install suggestion" onClick={() => setDismissed(true)}>×</button>
      <div className="pwa-install-suggestion-icon" aria-hidden="true">⌂</div>
      <div className="pwa-install-suggestion-copy"><strong>Use the portal like an app</strong><span>Install for fast startup, offline access, and automatic sync.</span></div>
      <button className="pwa-install-button" type="button" onClick={() => void install()}>Install app</button>
    </aside>}
  </>;
}
