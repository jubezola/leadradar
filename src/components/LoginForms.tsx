"use client";

import { useActionState } from "react";
import Link from "next/link";
import { Loader2, LockKeyhole } from "lucide-react";
import { loginAction, ownerStep2Action } from "@/app/actions";

function ErrorBox({ msg }: { msg?: string }) {
  if (!msg) return null;
  return (
    <p role="alert" className="rounded-xl border border-hot-100 bg-hot-50 px-3.5 py-2.5 text-sm text-hot-700">
      {msg}
    </p>
  );
}

export function LoginForm() {
  const [state, action, pending] = useActionState(loginAction, undefined);
  return (
    <form action={action} className="space-y-4">
      <div>
        <label htmlFor="email" className="label">E-mail</label>
        <input id="email" name="email" type="email" autoComplete="username" required className="input" placeholder="nome@empresa.com" defaultValue={state?.email} key={state?.email} />
      </div>
      <div>
        <label htmlFor="password" className="label">Senha</label>
        <input id="password" name="password" type="password" autoComplete="current-password" required className="input" />
      </div>
      <ErrorBox msg={state?.error} />
      <button type="submit" disabled={pending} className="btn-primary w-full py-3">
        {pending && <Loader2 className="h-4 w-4 animate-spin" />} Entrar
      </button>
    </form>
  );
}

export function OwnerStep2Form() {
  const [state, action, pending] = useActionState(ownerStep2Action, undefined);
  return (
    <form action={action} className="space-y-4">
      <div className="flex items-center gap-3 rounded-xl border border-signal-100 bg-signal-50 px-3.5 py-3 text-sm text-signal-700">
        <LockKeyhole className="h-4 w-4 shrink-0" />
        Primeira senha confirmada. Introduza a segunda senha do dono.
      </div>
      <div>
        <label htmlFor="password" className="label">Segunda senha</label>
        <input id="password" name="password" type="password" autoComplete="off" autoFocus required className="input" />
      </div>
      <ErrorBox msg={state?.error} />
      <button type="submit" disabled={pending} className="btn-primary w-full py-3">
        {pending && <Loader2 className="h-4 w-4 animate-spin" />} Confirmar e entrar
      </button>
      <Link href="/login" className="block text-center text-sm text-ink-500 hover:text-ink-800">
        Recomeçar o login
      </Link>
    </form>
  );
}
