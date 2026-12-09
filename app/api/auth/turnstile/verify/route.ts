import { NextResponse } from "next/server";
import { turnstileRemoteIp, verifyTurnstile } from "@/lib/auth/turnstile";

export async function POST(request: Request) {
  let body: { token?: unknown; action?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Complete the human verification and try again." }, { status: 400 });
  }

  const token = typeof body.token === "string" ? body.token : "";
  const action = typeof body.action === "string" ? body.action : null;

  const result = await verifyTurnstile(token, action, turnstileRemoteIp(request));
  if (!result.ok) {
    const status = result.reason.includes("not configured") ? 500 : 403;
    return NextResponse.json({ error: result.reason }, { status });
  }

  return NextResponse.json({ ok: true });
}
