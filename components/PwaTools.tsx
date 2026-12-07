"use client";

import { useEffect, useState } from "react";

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

export function PwaTools() {
  const [installEvent, setInstallEvent] = useState<InstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if ("serviceWorker" in navigator) {
      void navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).then((registration) => registration.update());
    }
    const onInstallAvailable = (event: Event) => { event.preventDefault(); setInstallEvent(event as InstallPromptEvent); };
    const onInstalled = () => { setInstalled(true); setInstallEvent(null); };
    const requestSync = () => window.dispatchEvent(new CustomEvent("dodola-offline-sync"));
    window.addEventListener("beforeinstallprompt", onInstallAvailable);
    window.addEventListener("appinstalled", onInstalled);
    const onOnline = () => requestSync();
    window.addEventListener("online", onOnline);
    return () => {
      window.removeEventListener("beforeinstallprompt", onInstallAvailable);
      window.removeEventListener("appinstalled", onInstalled);
      window.removeEventListener("online", onOnline);
    };
  }, []);

  const install = async () => {
    if (!installEvent) return;
    await installEvent.prompt();
    const choice = await installEvent.userChoice;
    if (choice.outcome === "accepted") setInstallEvent(null);
  };

  return <>
    {!installEvent || installed || dismissed ? null : <aside className="pwa-install-suggestion" aria-label="Install school portal">
      <button className="pwa-install-dismiss" type="button" aria-label="Dismiss install suggestion" onClick={() => setDismissed(true)}>×</button>
      <div className="pwa-install-suggestion-icon" aria-hidden="true">⌂</div>
      <div className="pwa-install-suggestion-copy"><strong>Use the portal like an app</strong><span>Install for fast startup and automatic updates.</span></div>
      <button className="pwa-install-button" type="button" onClick={() => void install()}>Install app</button>
    </aside>}
  </>;
}
