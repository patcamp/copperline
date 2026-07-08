import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { getConnection } from "@/lib/qbo/client";
import { revokeToken } from "@/lib/qbo/oauth";
import { decrypt } from "@/lib/crypto";
import { env } from "@/lib/env";

export const dynamic = "force-dynamic";

export async function POST() {
  const supabase = supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.redirect(new URL("/login", env.APP_URL));

  const { data: membership } = await supabase
    .from("org_members")
    .select("org_id")
    .eq("user_id", user.id)
    .limit(1)
    .single();
  if (!membership) return NextResponse.redirect(new URL("/settings", env.APP_URL));

  const conn = await getConnection(membership.org_id);
  if (conn) {
    await revokeToken(decrypt(conn.refresh_token_enc));
    await supabaseAdmin()
      .from("quickbooks_connections")
      .update({ status: "disconnected" })
      .eq("id", conn.id);
  }
  return NextResponse.redirect(new URL("/settings", env.APP_URL));
}
