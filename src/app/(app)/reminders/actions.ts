"use server";
import { revalidatePath } from "next/cache";
import { supabaseServer } from "@/lib/supabase/server";
import { currentOrg } from "@/lib/org";

export async function createRule(formData: FormData) {
  const org = await currentOrg();
  if (!org) return;
  const supabase = supabaseServer();
  await supabase.from("reminder_rules").insert({
    org_id: org.id,
    name: String(formData.get("name") || "Reminder"),
    days_overdue: Number(formData.get("days_overdue") || 0),
    template_subject: String(formData.get("template_subject") || ""),
    template_body: String(formData.get("template_body") || ""),
  });
  revalidatePath("/reminders");
}

export async function toggleRule(formData: FormData) {
  const supabase = supabaseServer();
  await supabase
    .from("reminder_rules")
    .update({ active: formData.get("active") === "true" })
    .eq("id", String(formData.get("id")));
  revalidatePath("/reminders");
}

export async function updateRule(formData: FormData) {
  const supabase = supabaseServer();
  await supabase
    .from("reminder_rules")
    .update({
      name: String(formData.get("name") || "Reminder"),
      days_overdue: Number(formData.get("days_overdue") || 0),
      template_subject: String(formData.get("template_subject") || ""),
      template_body: String(formData.get("template_body") || ""),
    })
    .eq("id", String(formData.get("id")));
  revalidatePath("/reminders");
}

export async function deleteRule(formData: FormData) {
  const supabase = supabaseServer();
  await supabase.from("reminder_rules").delete().eq("id", String(formData.get("id")));
  revalidatePath("/reminders");
}
