#!/usr/bin/env node
/**
 * Generates the two server-only secrets the OTP recovery flow needs.
 *
 *   npm run gen:secrets
 *
 * Paste the output into .env.local and into Vercel. Each value is 48 random
 * bytes, base64url encoded. Never put these in a NEXT_PUBLIC_ variable, a commit,
 * or a chat message.
 */

import { randomBytes } from "node:crypto";

const secret = () => randomBytes(48).toString("base64url");

const pepper = secret();
let ticket = secret();
// Astronomically unlikely, but the two must never be equal.
while (ticket === pepper) ticket = secret();

console.log(`
Add these to .env.local and to Vercel (Production, Preview, Development):

RECOVERY_OTP_PEPPER=${pepper}
RECOVERY_TICKET_SECRET=${ticket}

Both are server-only. Do not prefix either with NEXT_PUBLIC_.
Redeploy after adding them to Vercel; environment changes are read at build time.
`);
