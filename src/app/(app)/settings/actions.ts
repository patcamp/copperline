"use server";
import { revalidatePath } from "next/cache";
import { supabaseServer } from "@/lib/supabase/server";
import { currentOrg } from "@/lib/org";

export async function renameOrg(formData: FormData) {
  const org = await currentOrg();
  if (!org) return;
  const supabase = supabaseServer();
  await supabase
    .from("orgs")
    .update({ name: String(formData.get("name") || org.name) })
    .eq("id", org.id);
  revalidatePath("/", "layout");
}
