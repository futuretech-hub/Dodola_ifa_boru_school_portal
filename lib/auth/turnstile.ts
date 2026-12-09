import "server-only";

export type TurnstileResult = { ok: true } | { ok: false; reason: string };

type SiteverifyResponse = {
  success?: boolean;
  "error-codes"?: string[];
  challenge_ts?: string;
  hostname?: string;
  action?: string;
};

/** Cloudflare states tokens are valid for 300 seconds. Stay inside that. */
const MAX_TOKEN_AGE_MS = 5 * 60 * 1000;

// Cloudflare tokens are single use, so remember the ones already spent. This is a
// best-effort guard per server instance; the real replay protection is that the
// token is also tied to one request.
const spentTokens = new Map<string, number>();

function pruneSpent(now: number) {
  for (const [token, seenAt] of spentTokens) {
    if (now - seenAt > MAX_TOKEN_AGE_MS) spentTokens.delete(token);
  }
}

/**
 * Verify a Turnstile token with Cloudflare.
 *
 * `success` alone is not enough. This also checks:
 *  - the action matches the form that produced it, so a token minted for the
 *    register form cannot be spent on password recovery;
 *  - the challenge is not older than five minutes;
 *  - the hostname is the expected site, when configured;
 *  - the token has not already been used.
 */
export async function verifyTurnstile(
  token: string,
  expectedAction: string | null,
  remoteIp?: string | null,
): Promise<TurnstileResult> {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret) {
    // A missing secret must not silently disable the check.
    return { ok: false, reason: "Human verification is not configured on the server." };
  }
  if (!token) {
    return { ok: false, reason: "Complete the human verification and try again." };
  }

  const now = Date.now();
  pruneSpent(now);
  if (spentTokens.has(token)) {
    return { ok: false, reason: "That verification was already used. Complete the box again." };
  }

  const formData = new FormData();
  formData.append("secret", secret);
  formData.append("response", token);
  if (remoteIp) formData.append("remoteip", remoteIp);

  let result: SiteverifyResponse;
  try {
    const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body: formData,
      cache: "no-store",
    });
    if (!response.ok) {
      return { ok: false, reason: "Human verification could not be checked. Try again." };
    }
    result = (await response.json()) as SiteverifyResponse;
  } catch {
    return { ok: false, reason: "Human verification could not be reached. Check your connection and try again." };
  }

  if (!result.success) {
    const codes = result["error-codes"] ?? [];
    if (codes.includes("timeout-or-duplicate")) {
      return { ok: false, reason: "That verification expired or was already used. Complete the box again." };
    }
    return { ok: false, reason: "Human verification failed. Please complete the box again." };
  }

  if (expectedAction && result.action && result.action !== expectedAction) {
    return { ok: false, reason: "Human verification did not match this form. Reload and try again." };
  }

  if (result.challenge_ts) {
    const challengedAt = Date.parse(result.challenge_ts);
    if (Number.isFinite(challengedAt) && now - challengedAt > MAX_TOKEN_AGE_MS) {
      return { ok: false, reason: "That verification is too old. Complete the box again." };
    }
  }

  const expectedHost = process.env.TURNSTILE_EXPECTED_HOSTNAME;
  if (expectedHost && result.hostname && result.hostname !== expectedHost) {
    return { ok: false, reason: "Human verification came from an unexpected site." };
  }

  spentTokens.set(token, now);
  return { ok: true };
}

export function turnstileRemoteIp(request: Request) {
  const forwardedFor = request.headers.get("x-forwarded-for");
  if (forwardedFor) return forwardedFor.split(",")[0].trim();
  return request.headers.get("x-real-ip");
}
