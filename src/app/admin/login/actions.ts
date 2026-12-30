"use server";

import { redirect } from "next/navigation";
import { login, logout } from "@/lib/auth";

export type AuthState = { error?: string };

export async function loginAction(_: AuthState, form: FormData): Promise<AuthState> {
  const r = await login(String(form.get("email") ?? ""), String(form.get("password") ?? ""));
  if (!r.ok) return { error: r.error };
  redirect("/admin");
}

export async function logoutAction() {
  await logout();
  redirect("/admin/login");
}
