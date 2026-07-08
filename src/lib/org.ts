import "server-only";
import { supabaseServer } from "@/lib/supabase/server";

/** v1 assumption: one org per user. The schema supports many; the UI doesn't yet. */
export async function currentOrg() {
  const supabase = supabaseServer();
  const { data } = await supabase.from("orgs").select("id, name, trade").limit(1).single();
  return data;
}
