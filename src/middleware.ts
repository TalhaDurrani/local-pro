import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";

const PROTECTED_PREFIXES = ["/dashboard", "/onboarding", "/admin", "/home"];
const ADMIN_PREFIXES = ["/admin"];
const AUTH_ROUTES = ["/auth"];

export async function middleware(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options),
          );
        },
      },
    },
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const redirectWithCookies = (url: URL) => {
    const redirected=NextResponse.redirect(url);
    for(const cookie of response.cookies.getAll())redirected.cookies.set(cookie);
    return redirected;
  };
  const path = request.nextUrl.pathname;
  const isProtected = PROTECTED_PREFIXES.some((p) => path.startsWith(p));
  const isAdmin = ADMIN_PREFIXES.some((p) => path.startsWith(p));
  const isAuthRoute = AUTH_ROUTES.includes(path);

  if (!user && isProtected) {
    const url = request.nextUrl.clone();
    url.pathname = "/auth";
    url.searchParams.set("mode", "login");
    url.searchParams.set("next", path);
    return redirectWithCookies(url);
  }

  if (user) {
    const { data: profile } = await supabase
      .from("profiles")
      .select("role, is_banned")
      .eq("id", user.id)
      .maybeSingle();

    if (profile?.is_banned) {
      await supabase.auth.signOut();
      const url = request.nextUrl.clone();
      url.pathname = "/";
      url.search = "?banned=1";
      return redirectWithCookies(url);
    }

    if ((isAdmin && profile?.role !== "superadmin") || (path.startsWith("/home") && profile?.role !== "user")) {
      const url = request.nextUrl.clone();
      url.pathname = "/dashboard";
      return redirectWithCookies(url);
    }

    if (isAuthRoute) {
      const url = request.nextUrl.clone();
      url.pathname = profile?.role === "superadmin" ? "/admin" : "/dashboard";
      url.searchParams.delete("mode"); url.searchParams.delete("next"); url.searchParams.delete("role");
      return redirectWithCookies(url);
    }
  }

  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|sw\\.js|manifest\\.webmanifest|api/push/dispatch|api/webhooks/whatsapp|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"],
};
