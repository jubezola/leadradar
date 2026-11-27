import Link from "next/link";
import { ArrowRight, CalendarClock, Search } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { dashboardStats } from "@/lib/services";
import { STAGES } from "@/lib/constants";
import { PageHeader } from "@/components/PageHeader";
import { DiagBadge, ScorePill, Stars } from "@/components/Badges";
import { eur, fmtDay, todayIso } from "@/lib/format";

export const metadata = { title: "Painel | LeadRadar" };


export default async function Dashboard() {
  const user = await requireUser();
  const s = await dashboardStats(user);
  const totalLeads = Object.values(s.byStage).reduce((a, b) => a + (b ?? 0), 0);
  const won = s.byStage.ganho ?? 0;
  const closed = won + (s.byStage.perdido ?? 0);
  const conversion = closed ? Math.round((won / closed) * 100) : null;
  const pipeline = STAGES.filter((x) => x.id !== "perdido");
  const maxStage = Math.max(1, ...pipeline.map((x) => s.byStage[x.id] ?? 0));

  return (
    <>
      <PageHeader
        title={`Olá, ${user.name.split(" ")[0]}`}
        subtitle={user.role === "owner" ? "Visão geral de toda a equipa." : "O seu resumo de prospecção."}
        actions={
          <Link href="/app/pesquisa" className="btn-signal">
            <Search className="h-4 w-4" /> Nova pesquisa
          </Link>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Empresas analisadas" value={s.businesses} hint={`${s.searches} pesquisa${s.searches === 1 ? "" : "s"}`} />
        <Stat label="Leads no funil" value={totalLeads} hint={`${totalLeads - closed} em aberto`} />
        <Stat label="Negócios ganhos" value={won} hint={s.wonValue ? eur(s.wonValue) : "—"} />
        <Stat label="Taxa de conversão" value={conversion === null ? "—" : `${conversion}%`} hint="ganhos / fechados" />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <section className="card p-5 md:p-6">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">Melhores oportunidades por contactar</h2>
            <Link href="/app/pesquisa" className="text-sm text-signal-600 hover:underline">Ver pesquisas</Link>
          </div>
          {s.hot.length === 0 ? (
            <Empty text="Ainda não há empresas. Faça a primeira pesquisa para encher o radar." />
          ) : (
            <ul className="mt-4 divide-y divide-ink-100">
              {s.hot.map((b) => (
                <li key={b.id}>
                  <Link href={`/app/empresa/${b.id}`} className="-mx-2 flex items-center gap-4 rounded-xl px-2 py-3 hover:bg-ink-50">
                    <ScorePill score={b.score} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{b.name}</p>
                      <p className="truncate text-xs text-ink-500">{[b.niche, b.city].filter(Boolean).join(" · ")}</p>
                    </div>
                    <div className="hidden sm:block"><Stars rating={b.rating} count={Number(b.review_count)} /></div>
                    <DiagBadge status={b.status} platform={b.social_platform} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="space-y-6">
          <section className="card p-5 md:p-6">
            <h2 className="font-semibold">Funil</h2>
            <ul className="mt-4 space-y-3">
              {pipeline.map((st) => {
                const n = s.byStage[st.id] ?? 0;
                return (
                  <li key={st.id} className="grid grid-cols-[88px_1fr_32px] items-center gap-3 text-sm">
                    <span className="text-ink-600">{st.label}</span>
                    <span className="h-2 overflow-hidden rounded-full bg-ink-100">
                      <span className="block h-full rounded-full bg-signal-500" style={{ width: `${(n / maxStage) * 100}%` }} />
                    </span>
                    <span className="text-right font-mono tabular-nums">{n}</span>
                  </li>
                );
              })}
            </ul>
            <Link href="/app/funil" className="mt-5 inline-flex items-center gap-1 text-sm text-signal-600 hover:underline">
              Abrir funil <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </section>

          <section className="card p-5 md:p-6">
            <h2 className="flex items-center gap-2 font-semibold"><CalendarClock className="h-4 w-4 text-warm-500" /> Follow-ups próximos</h2>
            {s.followups.length === 0 ? (
              <Empty text="Sem follow-ups para os próximos 3 dias." />
            ) : (
              <ul className="mt-3 divide-y divide-ink-100 text-sm">
                {s.followups.map((l) => {
                  const late = l.next_followup! < todayIso();
                  return (
                    <li key={l.id}>
                      <Link href={`/app/empresa/${l.business_id}`} className="flex items-center justify-between gap-3 py-2.5 hover:text-signal-700">
                        <span className="truncate">{l.name}</span>
                        <span className={`shrink-0 font-mono text-xs ${late ? "text-hot-500" : "text-ink-500"}`}>
                          {fmtDay(l.next_followup!)}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      </div>

      {user.role === "owner" && s.team.length > 0 && (
        <section className="card mt-6 overflow-hidden">
          <h2 className="px-5 pt-5 font-semibold md:px-6">Desempenho da equipa</h2>
          <div className="overflow-x-auto">
            <table className="mt-3 w-full text-sm">
              <thead className="text-left text-xs uppercase tracking-wide text-ink-400">
                <tr>
                  <th className="px-5 py-2 font-medium md:px-6">Pessoa</th>
                  <th className="px-3 py-2 text-right font-medium">Pesquisas</th>
                  <th className="px-3 py-2 text-right font-medium">Mensagens</th>
                  <th className="px-3 py-2 text-right font-medium">Leads</th>
                  <th className="px-3 py-2 text-right font-medium">Ganhos</th>
                  <th className="px-5 py-2 text-right font-medium md:px-6">Conversão</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-100">
                {s.team.map((t) => (
                  <tr key={t.id}>
                    <td className="px-5 py-3 md:px-6">
                      {t.name} {t.role === "owner" && <span className="ml-1 text-xs text-ink-400">(dono)</span>}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums">{t.searches}</td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums">{t.messages}</td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums">{t.leads}</td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums">{t.won}</td>
                    <td className="px-5 py-3 text-right font-mono tabular-nums md:px-6">
                      {t.leads ? `${Math.round((Number(t.won) / Number(t.leads)) * 100)}%` : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}

function Stat({ label, value, hint }: { label: string; value: number | string; hint?: string }) {
  return (
    <div className="card p-4 md:p-5">
      <p className="text-xs font-medium uppercase tracking-wide text-ink-400">{label}</p>
      <p className="mt-2 font-mono text-3xl font-semibold tabular-nums tracking-tight">{value}</p>
      {hint && <p className="mt-1 text-xs text-ink-500">{hint}</p>}
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="mt-4 rounded-xl border border-dashed border-ink-200 px-4 py-8 text-center text-sm text-ink-500">{text}</p>;
}
