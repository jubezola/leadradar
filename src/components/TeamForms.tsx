"use client";

import { useActionState, useState, useTransition } from "react";
import { Loader2, UserPlus } from "lucide-react";
import { createEmployeeAction, toggleEmployeeAction, updateEmployeeAction } from "@/app/actions";

export function CreateEmployeeForm() {
  const [state, action, pending] = useActionState(createEmployeeAction, undefined);
  return (
    <form action={action} className="card space-y-3 p-5 md:p-6">
      <h2 className="flex items-center gap-2 font-semibold"><UserPlus className="h-4 w-4 text-signal-500" /> Novo funcionário</h2>
      <div>
        <label className="label" htmlFor="new-name">Nome</label>
        <input id="new-name" name="name" required className="input" />
      </div>
      <div>
        <label className="label" htmlFor="new-email">E-mail</label>
        <input id="new-email" name="email" type="email" required className="input" />
      </div>
      <div>
        <label className="label" htmlFor="new-password">Senha inicial</label>
        <input id="new-password" name="password" type="text" minLength={8} required className="input font-mono" autoComplete="off" />
        <p className="mt-1 text-xs text-ink-400">Mínimo 8 caracteres. Partilhe-a com o funcionário por um canal seguro.</p>
      </div>
      <button disabled={pending} className="btn-primary w-full">
        {pending && <Loader2 className="h-4 w-4 animate-spin" />} Criar conta
      </button>
      {state?.error && <p className="text-sm text-hot-700">{state.error}</p>}
      {state?.ok && <p className="text-sm text-signal-700">{state.ok}</p>}
    </form>
  );
}

export function EmployeeRow({
  e,
}: {
  e: { id: number; name: string; email: string; active: number; leads: number; won: number; last_login: string | null };
}) {
  const [open, setOpen] = useState(false);
  const [toggling, startToggle] = useTransition();
  const [state, action, pending] = useActionState(updateEmployeeAction, undefined);

  return (
    <li className="px-5 py-4 md:px-6">
      <div className="flex flex-wrap items-center gap-3">
        <span className={`flex h-9 w-9 items-center justify-center rounded-full text-sm font-semibold ${e.active ? "bg-signal-50 text-signal-700" : "bg-ink-100 text-ink-400"}`}>
          {e.name.slice(0, 1).toUpperCase()}
        </span>
        <div className="min-w-0 flex-1">
          <p className={`font-medium ${e.active ? "" : "text-ink-400 line-through"}`}>{e.name}</p>
          <p className="truncate text-xs text-ink-500">{e.email}</p>
        </div>
        <span className="text-xs text-ink-500">
          <span className="font-mono">{e.leads}</span> leads · <span className="font-mono">{e.won}</span> ganhos
        </span>
        <div className="flex gap-2">
          <button onClick={() => setOpen((o) => !o)} className="btn-ghost px-3 py-1.5 text-xs">Editar</button>
          <button
            onClick={() => startToggle(() => toggleEmployeeAction(e.id))}
            disabled={toggling}
            className={`btn px-3 py-1.5 text-xs ${e.active ? "border border-hot-100 text-hot-700 hover:bg-hot-50" : "border border-signal-100 text-signal-700 hover:bg-signal-50"}`}
          >
            {toggling && <Loader2 className="h-3 w-3 animate-spin" />}
            {e.active ? "Desativar" : "Reativar"}
          </button>
        </div>
      </div>
      {open && (
        <form action={action} className="mt-4 grid gap-3 rounded-xl bg-ink-50 p-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <input type="hidden" name="id" value={e.id} />
          <div>
            <label className="label" htmlFor={`name-${e.id}`}>Nome</label>
            <input id={`name-${e.id}`} name="name" defaultValue={e.name} className="input" />
          </div>
          <div>
            <label className="label" htmlFor={`pw-${e.id}`}>Nova senha (opcional)</label>
            <input id={`pw-${e.id}`} name="password" type="text" minLength={8} className="input font-mono" autoComplete="off" placeholder="deixe vazio para manter" />
          </div>
          <button disabled={pending} className="btn-primary">{pending && <Loader2 className="h-4 w-4 animate-spin" />} Guardar</button>
          {(state?.error || state?.ok) && (
            <p className={`text-sm sm:col-span-3 ${state.error ? "text-hot-700" : "text-signal-700"}`}>{state.error ?? state.ok}</p>
          )}
        </form>
      )}
    </li>
  );
}
