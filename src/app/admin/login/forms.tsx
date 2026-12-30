"use client";

import { useActionState } from "react";
import { SubmitButton } from "@/components/ui/form";
import { loginAction, type AuthState } from "./actions";

const init: AuthState = {};

function Err({ s }: { s: AuthState }) {
  return s.error ? (
    <p className="rounded-md bg-danger/10 px-3 py-2 text-sm text-danger" role="alert">
      {s.error}
    </p>
  ) : null;
}

export function LoginForm() {
  const [s, action] = useActionState(loginAction, init);
  return (
    <form action={action} className="grid gap-4">
      <label className="block">
        <span className="mb-1.5 block text-sm font-medium text-ink/80">Email</span>
        <input name="email" type="email" autoComplete="username" required className="field" />
      </label>
      <label className="block">
        <span className="mb-1.5 block text-sm font-medium text-ink/80">Password</span>
        <input name="password" type="password" autoComplete="current-password" required className="field" />
      </label>
      <Err s={s} />
      <SubmitButton className="btn-dark w-full" pendingText="Signing in…">
        Sign in
      </SubmitButton>
    </form>
  );
}
