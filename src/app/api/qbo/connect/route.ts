import { NextResponse } from "next/server";
import crypto from "node:crypto";
import { cookies } from "next/headers";
import { authorizeUrl } from "@/lib/qbo/oauth";
import { supabaseServer } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/**
 * Starts the Intuit authorize flow. This exact route doubles as the
 * mandated Reconnect URL — reconnect IS the connect flow; the same
 * realm simply rebinds.
 */
export async function GET() {
  const supabase = supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.redirect(new URL("/login", process.env.APP_URL!));

  const state = crypto.randomBytes(16).toString("hex");
  cookies().set("qbo_oauth_state", state, {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    maxAge: 600,
    path: "/",
  });

  return NextResponse.redirect(authorizeUrl(state));
}
