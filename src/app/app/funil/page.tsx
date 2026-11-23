import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { all } from "@/lib/db";
import { listLeads } from "@/lib/services";
import { todayIso } from "@/lib/format";
import { PageHeader } from "@/components/PageHeader";
import { Kanban } from "@/components/Kanban";

export const metadata = { title: "Funil | LeadRadar" };

export default async function PipelinePage({ searchParams }: { searchParams: Promise<{ pessoa?: string }> }) {
  const user = await requireUser();
  const isOwner = user.role === "owner";
  const pessoa = Number((await searchParams).pessoa) || undefined;
  const leads = await listLeads(user, isOwner ? pessoa : undefined);
  const team = isOwner ? await all<{ id: number; name: string }>(`SELECT id, name FROM users WHERE active = 1 AND kind = 'team' ORDER BY role DESC, name`) : [];

  return (
    <>
      <PageHeader
        title="Funil"
        subtitle="Arraste os cartões entre fases. Cada mudança fica registada no histórico do lead."
        actions={
          isOwner && team.length > 1 ? (
            <div className="flex flex-wrap gap-1 rounded-xl bg-ink-100 p-1 text-sm">
              <Link href="/app/funil" className={`rounded-lg px-3 py-1.5 ${!pessoa ? "bg-white font-medium shadow-sm" : "text-ink-500"}`}>Todos</Link>
              {team.map((t) => (
                <Link
                  key={t.id}
                  href={`/app/funil?pessoa=${t.id}`}
                  className={`rounded-lg px-3 py-1.5 ${pessoa === t.id ? "bg-white font-medium shadow-sm" : "text-ink-500"}`}
                >
                  {t.name.split(" ")[0]}
                </Link>
              ))}
            </div>
          ) : null
        }
      />
      {leads.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-ink-200 px-4 py-14 text-center text-sm text-ink-500">
          O funil está vazio. Abra uma empresa numa pesquisa e envie a primeira mensagem.{" "}
          <Link href="/app/pesquisa" className="font-medium text-signal-600 hover:underline">Ir para a pesquisa</Link>
        </p>
      ) : (
        <Kanban leads={leads} showAssignee={isOwner} today={todayIso()} />
      )}
    </>
  );
}
