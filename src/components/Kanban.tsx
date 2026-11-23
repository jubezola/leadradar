"use client";

import { useOptimistic, useState, useTransition } from "react";
import Link from "next/link";
import { CalendarClock, GripVertical } from "lucide-react";
import { moveLeadAction } from "@/app/actions";
import { STAGES, type Stage } from "@/lib/constants";

export type KanbanLead = {
  id: number;
  business_id: number;
  stage: Stage;
  name: string;
  city: string | null;
  score: number | null;
  assignee_name: string | null;
  next_followup: string | null;
  deal_value: number | null;
  last_note: string | null;
};

const ACCENT: Record<Stage, string> = {
  contactado: "bg-ink-400",
  respondeu: "bg-sky-500",
  reuniao: "bg-violet-500",
  proposta: "bg-warm-500",
  ganho: "bg-signal-500",
  perdido: "bg-hot-500",
};

export function Kanban({ leads, showAssignee, today }: { leads: KanbanLead[]; showAssignee: boolean; today: string }) {
  const [items, setOptimistic] = useOptimistic(leads, (state, { id, stage }: { id: number; stage: Stage }) =>
    state.map((l) => (l.id === id ? { ...l, stage } : l)),
  );
  const [, startTransition] = useTransition();
  const [dragging, setDragging] = useState<number | null>(null);
  const [over, setOver] = useState<Stage | null>(null);

  const move = (id: number, stage: Stage) =>
    startTransition(async () => {
      setOptimistic({ id, stage });
      await moveLeadAction(id, stage);
    });

  return (
    <div className="-mx-4 overflow-x-auto px-4 pb-4 md:-mx-8 md:px-8">
      <div className="grid min-w-[1320px] grid-cols-6 gap-3">
        {STAGES.map((col) => {
          const colItems = items.filter((l) => l.stage === col.id);
          const total = colItems.reduce((s, l) => s + (l.deal_value ?? 0), 0);
          return (
            <div
              key={col.id}
              onDragOver={(e) => {
                e.preventDefault();
                setOver(col.id);
              }}
              onDragLeave={() => setOver((o) => (o === col.id ? null : o))}
              onDrop={(e) => {
                e.preventDefault();
                const id = Number(e.dataTransfer.getData("text/plain"));
                setOver(null);
                setDragging(null);
                if (id) move(id, col.id);
              }}
              className={`flex min-h-[60vh] flex-col rounded-2xl p-2 transition ${over === col.id ? "bg-signal-50 ring-2 ring-signal-300" : "bg-ink-100/60"}`}
            >
              <div className="flex items-center justify-between px-2 py-2">
                <span className="flex items-center gap-2 text-sm font-semibold">
                  <span className={`h-2 w-2 rounded-full ${ACCENT[col.id]}`} /> {col.label}
                </span>
                <span className="font-mono text-xs text-ink-500">{colItems.length}</span>
              </div>
              {total > 0 && <p className="px-2 pb-2 font-mono text-xs text-ink-500">{total.toLocaleString("pt-PT")} €</p>}
              <div className="flex flex-1 flex-col gap-2">
                {colItems.map((l) => {
                  const late = l.next_followup && l.next_followup < today && col.id !== "ganho" && col.id !== "perdido";
                  return (
                    <article
                      key={l.id}
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData("text/plain", String(l.id));
                        e.dataTransfer.effectAllowed = "move";
                        setDragging(l.id);
                      }}
                      onDragEnd={() => setDragging(null)}
                      className={`group cursor-grab rounded-xl border border-ink-100 bg-white p-3 shadow-card active:cursor-grabbing ${dragging === l.id ? "opacity-40" : ""}`}
                    >
                      <div className="flex items-start gap-2">
                        <GripVertical className="mt-0.5 h-4 w-4 shrink-0 text-ink-300" />
                        <div className="min-w-0 flex-1">
                          <Link href={`/app/empresa/${l.business_id}`} className="block truncate text-sm font-medium hover:text-signal-700">
                            {l.name}
                          </Link>
                          <p className="truncate text-xs text-ink-500">
                            {l.city}
                            {showAssignee && l.assignee_name ? ` · ${l.assignee_name.split(" ")[0]}` : ""}
                          </p>
                        </div>
                        {l.score !== null && <span className="font-mono text-xs font-semibold text-ink-500">{l.score}</span>}
                      </div>
                      {l.last_note && <p className="mt-2 line-clamp-2 text-xs text-ink-600">{l.last_note}</p>}
                      {(l.next_followup || l.deal_value) && (
                        <div className="mt-2 flex items-center justify-between text-xs">
                          {l.next_followup ? (
                            <span className={`inline-flex items-center gap-1 ${late ? "font-medium text-hot-500" : "text-ink-500"}`}>
                              <CalendarClock className="h-3 w-3" />
                              {l.next_followup.slice(8, 10)}/{l.next_followup.slice(5, 7)}
                            </span>
                          ) : <span />}
                          {l.deal_value ? <span className="font-mono text-ink-600">{l.deal_value.toLocaleString("pt-PT")} €</span> : null}
                        </div>
                      )}
                      {/* Alternativa ao arrastar (telemóvel / teclado) */}
                      <select
                        aria-label="Mudar fase"
                        value={l.stage}
                        onChange={(e) => move(l.id, e.target.value as Stage)}
                        className="mt-2 w-full rounded-lg border border-ink-100 bg-ink-50 px-2 py-1 text-xs text-ink-600 md:hidden md:group-hover:block md:group-focus-within:block"
                      >
                        {STAGES.map((s) => (
                          <option key={s.id} value={s.id}>{s.label}</option>
                        ))}
                      </select>
                    </article>
                  );
                })}
                {colItems.length === 0 && (
                  <p className="rounded-xl border border-dashed border-ink-200 px-3 py-6 text-center text-xs text-ink-400">Arraste para aqui</p>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
