"use client";

import { useActionState, useTransition } from "react";
import { Loader2, Plus } from "lucide-react";
import { addToPipelineAction, moveLeadAction, updateLeadAction } from "@/app/actions";
import { STAGES, type Stage } from "@/lib/constants";

type Lead = { id: number; stage: Stage; assigned_to: number | null; next_followup: string | null; deal_value: number | null };

export function LeadPanel({
  businessId,
  lead,
  isOwner,
  team,
}: {
  businessId: number;
  lead: Lead | null;
  isOwner: boolean;
  team: { id: number; name: string }[];
}) {
  const [moving, startMove] = useTransition();
  const [adding, startAdd] = useTransition();
  const [state, action, saving] = useActionState(updateLeadAction, undefined);

  if (!lead) {
    return (
      <section className="card p-5 md:p-6">
        <h2 className="font-semibold">Acompanhamento</h2>
        <p className="mt-2 text-sm text-ink-500">
          Esta empresa ainda não está no funil. Ao enviar uma mensagem entra automaticamente na fase “Contactado”.
        </p>
        <button onClick={() => startAdd(() => addToPipelineAction(businessId))} disabled={adding} className="btn-ghost mt-4 w-full">
          {adding ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Adicionar ao funil
        </button>
      </section>
    );
  }

  return (
    <section className="card p-5 md:p-6">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold">Acompanhamento</h2>
        {moving && <Loader2 className="h-4 w-4 animate-spin text-ink-400" />}
      </div>

      <div className="mt-4 flex flex-wrap gap-1.5">
        {STAGES.map((s) => {
          const on = s.id === lead.stage;
          const tone = s.id === "ganho" ? "bg-signal-500 text-white" : s.id === "perdido" ? "bg-hot-500 text-white" : "bg-ink-900 text-white";
          return (
            <button
              key={s.id}
              type="button"
              disabled={moving}
              onClick={() => startMove(async () => void (await moveLeadAction(lead.id, s.id)))}
              className={`rounded-full px-3 py-1 text-xs font-medium transition ${on ? tone : "bg-ink-100 text-ink-600 hover:bg-ink-200"}`}
            >
              {s.label}
            </button>
          );
        })}
      </div>

      <form action={action} className="mt-5 space-y-3">
        <input type="hidden" name="leadId" value={lead.id} />
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label" htmlFor="next_followup">Próximo follow-up</label>
            <input id="next_followup" name="next_followup" type="date" defaultValue={lead.next_followup ?? ""} className="input" />
          </div>
          <div>
            <label className="label" htmlFor="deal_value">Valor (€)</label>
            <input id="deal_value" name="deal_value" inputMode="decimal" defaultValue={lead.deal_value ?? ""} placeholder="ex.: 650" className="input" />
          </div>
        </div>
        {isOwner && (
          <div>
            <label className="label" htmlFor="assigned_to">Responsável</label>
            <select id="assigned_to" name="assigned_to" defaultValue={lead.assigned_to ?? ""} className="input">
              <option value="">Sem responsável</option>
              {team.map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </select>
          </div>
        )}
        <div>
          <label className="label" htmlFor="note">Nova nota</label>
          <textarea id="note" name="note" rows={3} className="input resize-y" placeholder="ex.: Respondeu, pediu orçamento até sexta." />
        </div>
        <button disabled={saving} className="btn-primary w-full">
          {saving && <Loader2 className="h-4 w-4 animate-spin" />} Guardar
        </button>
        {state?.error && <p className="text-sm text-hot-700">{state.error}</p>}
        {state?.ok && <p className="text-sm text-signal-700">{state.ok}</p>}
      </form>
    </section>
  );
}
