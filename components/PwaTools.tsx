"use client";

import Image from "next/image";
import { useEffect, useState } from "react";

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

const ANDROID_APK_URL = "https://github.com/futuretech-hub/Dodola_ifa_boru_school_portal/releases/download/android-latest/dodola-ifa-boru-school-portal.apk";

function isStandaloneApp() {
  return window.matchMedia("(display-mode: standalone), (display-mode: window-controls-overlay)").matches
    || Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
}

export function PwaTools() {
  const [installEvent, setInstallEvent] = useState<InstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [showLaunch, setShowLaunch] = useState(false);
  const [nativeApp, setNativeApp] = useState(false);
  const [androidDismissed, setAndroidDismissed] = useState(false);

  useEffect(() => {
    const capacitor = (window as Window & { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
    const nativeTimer = window.setTimeout(() => {
      setNativeApp(Boolean(capacitor?.isNativePlatform?.()) || window.location.protocol === "capacitor:");
    }, 0);
    if (isStandaloneApp()) {
      const showTimer = window.setTimeout(() => setShowLaunch(true), 0);
      const hideTimer = window.setTimeout(() => setShowLaunch(false), 1450);
      return () => {
        window.clearTimeout(nativeTimer);
        window.clearTimeout(showTimer);
        window.clearTimeout(hideTimer);
      };
    }

    return () => window.clearTimeout(nativeTimer);
  }, []);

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
    {showLaunch && (
      <div className="pwa-launch-screen" role="status" aria-live="polite" aria-label="Opening Dodola Ifa Boru School Portal">
        <div className="pwa-launch-glow" aria-hidden="true" />
        <div className="pwa-launch-card">
          <div className="pwa-launch-mark"><Image src="/icons/icon-192.png" alt="" width={98} height={98} priority /></div>
          <p className="pwa-launch-kicker">Dodola Ifa Boru</p>
          <h1>School Portal</h1>
          <p className="pwa-launch-message">Preparing your workspace</p>
          <div className="pwa-launch-progress" aria-hidden="true"><span /></div>
        </div>
        <div className="pwa-launch-waves" aria-hidden="true"><span /><span /><span /></div>
      </div>
    )}
    {!installEvent || installed || dismissed ? null : <aside className="pwa-install-suggestion" aria-label="Install school portal">
      <button className="pwa-install-dismiss" type="button" aria-label="Dismiss install suggestion" onClick={() => setDismissed(true)}>×</button>
      <div className="pwa-install-suggestion-icon" aria-hidden="true">⌂</div>
      <div className="pwa-install-suggestion-copy"><strong>Use the portal like an app</strong><span>Install for fast startup and automatic updates.</span></div>
      <button className="pwa-install-button" type="button" onClick={() => void install()}>Install app</button>
    </aside>}
    {!nativeApp && !androidDismissed && <aside className="android-app-suggestion" aria-label="Get the Android app">
      <button className="android-app-dismiss" type="button" aria-label="Dismiss Android app suggestion" onClick={() => setAndroidDismissed(true)}>×</button>
      <div className="android-app-icon" aria-hidden="true">▣</div>
      <div className="android-app-copy"><strong>Get the Dodola Ifa Boru app</strong><span>Install the Android app for a focused portal experience.</span></div>
      <a className="android-app-button" href={ANDROID_APK_URL}>Get the app</a>
    </aside>}
  </>;
}
