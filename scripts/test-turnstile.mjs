#!/usr/bin/env node
/**
 * Self-test for the click-to-verify "I am human" box and its server-side check.
 *
 *   npm run test:turnstile
 *
 * Two things must hold:
 *  1. The widget never sends anything to Cloudflare before the visitor clicks, and
 *     its render options actually let the challenge run (execution: "render").
 *  2. The server rejects stale, replayed, wrong-action, wrong-host and
 *     missing-secret tokens, not just ones where `success` is false.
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
const verifier = readFileSync("lib/auth/turnstile.ts", "utf8");

console.log("\nThe box is visible and clickable");
check("renders a button as the checkbox", /<button[\s\S]{0,200}className=\{`turnstile-box/.test(widget));
check("shows the 'I am human' label", widget.includes("Verify you are human"));
check("draws a check square", css.includes(".turnstile-check"));
check("has a verified state", css.includes(".turnstile-box.is-verified"));
check("has an error state", css.includes(".turnstile-box.is-error"));
check("spins while checking", css.includes("@keyframes turnstileSpin"));
check("collapsed until clicked, so no empty gap", /\.turnstile-shell\s*\{[\s\S]*?max-height:\s*0/.test(css));

console.log("\nNothing runs until the visitor clicks");
check("the widget only renders inside the click handler path", /startChallenge[\s\S]*?window\.turnstile\.render/.test(widget));
check("the click handler calls startChallenge", /onClick=\{\(\)\s*=>\s*\{[\s\S]{0,120}startChallenge\(\)/.test(widget));
check("no render call at module scope", !/^window\.turnstile\.render/m.test(widget));
check("the script is loaded lazily, not in the document head", widget.includes("document.createElement(\"script\")"));
check("script loading is cached across widgets", widget.includes("turnstileScriptPromise"));

console.log("\nThe challenge can actually complete");
check(
  'execution is "render", not "execute" (execute waits for an explicit call)',
  widget.includes('execution: "render"') && !widget.includes('execution: "execute"'),
  "with execution:'execute' every click would spin forever",
);
check("explicit render mode is requested from Cloudflare", widget.includes("api.js?render=explicit"));
check("appearance is always", widget.includes('appearance: "always"'));
check("a callback hands the token to the parent", widget.includes("onTokenChangeRef.current(token)"));
check("expiry clears the token", /"expired-callback":\s*\(\)\s*=>\s*\{[\s\S]{0,120}onTokenChangeRef\.current\(""\)/.test(widget));
check("errors clear the token", /"error-callback":\s*\(\)\s*=>\s*\{[\s\S]{0,140}onTokenChangeRef\.current\(""\)/.test(widget));
check("a retry resets the mounted widget", widget.includes("window.turnstile.reset"));
check("unmount removes the widget", widget.includes("window.turnstile.remove"));

console.log("\nA spent token requires a fresh click");
check("the widget accepts a reset signal", widget.includes("resetSignal"));
check("the reset clears the parent token", /resetSignal, teardown[\s\S]{0,300}onTokenChangeRef\.current\(""\)/.test(widget));
check("registration bumps the reset after verifying", readFileSync("app/page.tsx", "utf8").includes("setRegistrationVerifyRound((round) => round + 1)"));
check("recovery bumps the reset after sending", readFileSync("app/page.tsx", "utf8").includes("setRecoveryVerifyRound((round) => round + 1)"));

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
check("registration verifies with the register action", readFileSync("app/page.tsx", "utf8").includes('action: "register"'));
check("recovery verifies with its own action", readFileSync("app/api/auth/recovery/request/route.ts", "utf8").includes("password-recovery"));

console.log(`\n${passed} passed, ${failed} failed\n`);
process.exit(failed === 0 ? 0 : 1);
