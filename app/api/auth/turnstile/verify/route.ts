import { NextResponse } from "next/server";

export async function POST(request: Request) {
  const secretKey = process.env.TURNSTILE_SECRET_KEY;
  if (!secretKey) {
    return NextResponse.json({ error: "Human verification is not configured on the server." }, { status: 500 });
  }

  let body: { token?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Complete the human verification and try again." }, { status: 400 });
  }

  const token = typeof body.token === "string" ? body.token : "";
  if (!token) {
    return NextResponse.json({ error: "Complete the human verification and try again." }, { status: 400 });
  }

  const formData = new FormData();
  formData.append("secret", secretKey);
  formData.append("response", token);
  const forwardedFor = request.headers.get("x-forwarded-for");
  if (forwardedFor) formData.append("remoteip", forwardedFor.split(",")[0].trim());

  const verificationResponse = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    body: formData,
    cache: "no-store",
  });
  const result = await verificationResponse.json() as { success?: boolean };

  if (!verificationResponse.ok || !result.success) {
    return NextResponse.json({ error: "Human verification failed. Please complete the checkbox again." }, { status: 403 });
  }

  return NextResponse.json({ ok: true });
}
