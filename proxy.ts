import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() { return request.cookies.getAll(); },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    },
  );

  const { data: { user } } = await supabase.auth.getUser();
  const pathname = request.nextUrl.pathname;
  // Every authenticated workspace redirects to the landing page when signed
  // out. `/admin` (academic leadership) must stay in this list: without it
  // the request slips past the proxy, streams the loading shell with HTTP
  // 200, and only redirects later from the server-component guard payload.
  const protectedRoute =
    pathname.startsWith("/student") ||
    pathname.startsWith("/teacher") ||
    pathname.startsWith("/super-admin") ||
    pathname.startsWith("/admin") ||
    pathname.startsWith("/timetable");
  if (protectedRoute && !user) {
    const login = request.nextUrl.clone();
    login.pathname = "/";
    return NextResponse.redirect(login);
  }
  return response;
}

export const config = { matcher: ["/student/:path*", "/teacher/:path*", "/super-admin/:path*", "/admin/:path*", "/timetable/:path*"] };
