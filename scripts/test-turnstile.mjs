#!/usr/bin/env node
/**
 * Self-test for automatic Turnstile verification and its server-side check.
 *
 *   npm run test:turnstile
 *
 * The portal draws no "I am human" box: the widget renders itself and solves the
 * challenge with no visitor interaction. These checks keep it that way, and stop
 * the server from accepting stale, replayed, wrong-action, wrong-host or
 * missing-secret tokens.
 */

import { readFileSync } from "node:fs";

let passed = 0;
let failed = 0;
const check = (name, condition, detail = "") => {
  if (condition) {
    passed += 1;
    console.log(`  passed  ${name}`);
  } else {
    failed += 1;
    console.log(`  FAILED  ${name}${detail ? ` — ${detail}` : ""}`);
  }
};

const widget = readFileSync("components/TurnstileWidget.tsx", "utf8");
const css = readFileSync("app/globals.css", "utf8");
const page = readFileSync("app/page.tsx", "utf8");
const verifier = readFileSync("lib/auth/turnstile.ts", "utf8");
const recoveryRoute = readFileSync("app/api/auth/recovery/request/route.ts", "utf8");

console.log("\nNo clickable box of ours");
check("no 'Verify you are human' label in the widget", !widget.includes("Verify you are human"));
check("the widget has no button element", !/<button/.test(widget));
check("no check-square markup", !widget.includes("turnstile-check") && !widget.includes("turnstile-box"));
check("no click handler in the widget", !widget.includes("onClick"));
check("the stylesheet has no box styles", !css.includes(".turnstile-box") && !css.includes(".turnstile-check"));
check("the stylesheet has no spinner of ours", !css.includes("turnstileSpin"));
check("no 'I am human' copy anywhere in the page", !page.includes("Verify you are human"));

console.log("\nVerification is automatic");
check("the widget mounts itself from an effect", /useEffect\(\(\)\s*=>\s*\{[\s\S]{0,200}mountWidget\(\)/.test(widget));
check("render runs without any visitor input", widget.includes("window.turnstile.render"));
check("explicit render mode is requested", widget.includes("api.js?render=explicit"));
check("the script is loaded lazily, not in the document head", widget.includes("document.createElement(\"script\")"));
check("script loading is cached across widgets", widget.includes("turnstileScriptPromise"));
check("a callback hands the token to the parent", widget.includes("onTokenChangeRef.current(token)"));
check("expiry clears the token", /"expired-callback":\s*\(\)\s*=>\s*onTokenChangeRef\.current\(""\)/.test(widget));
check("errors clear the token", /"error-callback":\s*\(\)\s*=>\s*onTokenChangeRef\.current\(""\)/.test(widget));
check("unmount removes the widget", widget.includes("window.turnstile.remove"));
check("the container is the only thing rendered", /return <div className="turnstile-shell" ref=\{containerRef\}/.test(widget));

console.log("\nA spent token is refreshed, not shown to the visitor");
check("the widget accepts a reset signal", widget.includes("resetSignal"));
check("the reset clears the parent token", /lastResetSignal\.current === resetSignal[\s\S]{0,300}onTokenChangeRef\.current\(""\)/.test(widget));
check("the reset reuses the live widget", widget.includes("window.turnstile.reset"));
check("a missing widget is re-mounted", /widgetIdRef\.current = null;\s*void mountWidget\(\)/.test(widget));
check("registration bumps the reset after verifying", page.includes("setRegistrationVerifyRound((round) => round + 1)"));
check("recovery bumps the reset after sending", page.includes("setRecoveryVerifyRound((round) => round + 1)"));

console.log("\nSubmit buttons wait for a token");
check("register needs a token", page.includes("disabled={isSubmitting || (!isLogin && !registrationTurnstileToken)}"));
check("recovery request needs a token", page.includes("disabled={isRecovering || !recoveryTurnstileToken}"));

console.log("\nServer-side checks");
check("no secret means fail closed", /if \(!secret\)\s*\{[\s\S]{0,200}ok: false/.test(verifier));
check("empty token is rejected", /if \(!token\)\s*\{[\s\S]{0,120}ok: false/.test(verifier));
check("tokens are only accepted for 5 minutes", verifier.includes("MAX_TOKEN_AGE_MS = 5 * 60 * 1000"));
check("challenge_ts age is enforced", verifier.includes("Date.parse(result.challenge_ts)"));
check("action must match the form", verifier.includes("result.action !== expectedAction"));
check("hostname is checked when configured", verifier.includes("TURNSTILE_EXPECTED_HOSTNAME"));
check("replays are rejected", verifier.includes("spentTokens.has(token)"));
check("a spent token is recorded", verifier.includes("spentTokens.set(token, now)"));
check("Cloudflare's duplicate code is recognised", verifier.includes("timeout-or-duplicate"));
check("registration verifies with the register action", page.includes('action: "register"'));
check("recovery verifies with its own action", recoveryRoute.includes("password-recovery"));
check("recovery verifies before any database work", recoveryRoute.indexOf("verifyTurnstile(") < recoveryRoute.indexOf("getSupabaseAdminClient()"));

console.log(`\n${passed} passed, ${failed} failed\n`);
process.exit(failed === 0 ? 0 : 1);
