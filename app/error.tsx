"use client";

import Link from "next/link";

export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <main className="route-loading"><section className="route-error-card"><span className="route-loading-mark">IFB</span><p className="dashboard-eyebrow">Something went wrong</p><h1>We could not open this page.</h1><p>Try again, or return to the portal sign-in page if the problem continues.</p><div className="route-error-actions"><button className="dashboard-button" type="button" onClick={reset}>Try again</button><Link className="dashboard-outline-button" href="/">Back to sign in</Link></div></section></main>;
}
