import Link from "next/link";
import { Download, Globe, Phone, Search } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { contactsSummary, countContacts, listContacts, parseContactFilters } from "@/lib/contacts";
import { DIAG_LABEL, stageLabel, type DiagStatus } from "@/lib/constants";
import { PageHeader } from "@/components/PageHeader";
import { ReverifyButton } from "@/components/ReverifyButton";
import { REVERIFY_BATCH, STALE_DAYS } from "@/lib/services";
import { DemoTag, DiagBadge, ScorePill, Stars } from "@/components/Badges";

export const metadata = { title: "Contatos | LeadRadar" };

const PAGE_SIZE = 100;

export default async function ContactsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const f = parseContactFilters(sp);

  const [rows, total, summary] = await Promise.all([
    listContacts(user, { ...f, pageSize: PAGE_SIZE }),
    countContacts(user, f),
    contactsSummary(user),
  ]);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = f.page ?? 1;

  // Mantém os filtros atuais nos links (paginação, atalhos, exportação).
  const qs = (over: Record<string, string | undefined>) => {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...sp, ...over })) if (v) q.set(k, v);
    const s = q.toString();
    return s ? `?${s}` : "";
  };
  const hasFilters = !!(f.q || f.niche || f.city || f.status || f.minScore || f.phone || f.funnel || sp.sort);

  const shortcuts: Array<{ label: string; n: number; params: Record<string, string | undefined> }> = [
    { label: "Todas", n: summary.total, params: {} },
    { label: "Quentes (70+)", n: summary.hot, params: { min: "70" } },
    { label: "Sem site", n: summary.nosite, params: { status: "none" } },
    { label: "Só redes sociais", n: summary.social, params: { status: "social" } },
    { label: "Por contactar", n: summary.untouched, params: { funil: "fora" } },
  ];

  return (
    <>
      <PageHeader
        title="Contatos"
        subtitle="Todas as empresas já pesquisadas e analisadas. Consultar esta lista não gasta créditos do Google."
        actions={
          user.role === "owner" ? (
            <a href={`/app/contatos/exportar${qs({ p: undefined })}`} className="btn-ghost">
              <Download className="h-4 w-4" /> Exportar CSV
            </a>
          ) : undefined
        }
      />

      {summary.stale > 0 && (
        <div className="card mb-4 flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
          <p className="text-ink-600">
            <strong className="font-semibold text-ink-900">{summary.stale.toLocaleString("pt-PT")}</strong> contatos não são
            verificados há mais de {STALE_DAYS} dias: o telefone pode estar errado ou a empresa já ter fechado.
          </p>
          <ReverifyButton label={`Verificar os ${Math.min(summary.stale, REVERIFY_BATCH)} mais antigos`} />
        </div>
      )}

      <div className="mb-4 flex flex-wrap gap-2">
        {shortcuts.map((s) => {
          const active =
            JSON.stringify(Object.fromEntries(Object.entries(s.params).filter(([, v]) => v))) ===
            JSON.stringify(
              Object.fromEntries(
                Object.entries({ min: sp.min, status: sp.status, funil: sp.funil }).filter(([, v]) => v),
              ),
            ) && !f.q && !f.niche && !f.city && !f.phone;
          return (
            <Link
              key={s.label}
              href={`/app/contatos${qs({ min: undefined, status: undefined, funil: undefined, p: undefined, ...s.params })}`}
              className={`rounded-full px-3 py-1.5 text-sm ring-1 transition ${active ? "bg-ink-900 text-white ring-ink-900" : "bg-white text-ink-600 ring-ink-100 hover:ring-signal-300"}`}
            >
              {s.label} <span className="ml-1 font-mono text-xs opacity-70">{s.n.toLocaleString("pt-PT")}</span>
            </Link>
          );
        })}
      </div>

      <form method="get" className="card mb-4 grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1fr_1fr]">
        <div className="sm:col-span-2 lg:col-span-1">
          <label className="label" htmlFor="q">Procurar</label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
            <input id="q" name="q" defaultValue={f.q} placeholder="Nome, morada, telefone, site…" className="input pl-9" />
          </div>
        </div>
        <div>
          <label className="label" htmlFor="nicho">Nicho</label>
          <select id="nicho" name="nicho" defaultValue={f.niche ?? ""} className="input">
            <option value="">Todos</option>
            {summary.niches.map((n) => (
              <option key={n.value} value={n.value}>{n.value} ({n.count})</option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="cidade">Cidade</label>
          <select id="cidade" name="cidade" defaultValue={f.city ?? ""} className="input">
            <option value="">Todas</option>
            {summary.cities.map((c) => (
              <option key={c.value} value={c.value}>{c.value} ({c.count})</option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="status">Diagnóstico</label>
          <select id="status" name="status" defaultValue={f.status ?? ""} className="input">
            <option value="">Todos</option>
            {(Object.keys(DIAG_LABEL) as DiagStatus[]).map((k) => (
              <option key={k} value={k}>{DIAG_LABEL[k]}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="sort">Ordenar por</label>
          <select id="sort" name="sort" defaultValue={f.sort} className="input">
            <option value="score">Pontuação</option>
            <option value="rating">Avaliação</option>
            <option value="reviews">Nº de avaliações</option>
            <option value="name">Nome</option>
            <option value="recent">Mais recentes</option>
          </select>
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 sm:col-span-2 lg:col-span-5">
          <label className="flex items-center gap-2 text-sm text-ink-600">
            <select name="min" defaultValue={sp.min ?? ""} className="input w-auto py-1.5">
              <option value="">Qualquer pontuação</option>
              <option value="70">Pontuação 70+</option>
              <option value="45">Pontuação 45+</option>
            </select>
          </label>
          <label className="flex items-center gap-2 text-sm text-ink-600">
            <select name="funil" defaultValue={f.funnel ?? ""} className="input w-auto py-1.5">
              <option value="">No funil ou não</option>
              <option value="fora">Ainda por contactar</option>
              <option value="dentro">Já no funil</option>
            </select>
          </label>
          <label className="flex items-center gap-2 text-sm text-ink-600">
            <input type="checkbox" name="tel" value="1" defaultChecked={f.phone} className="h-4 w-4 accent-signal-500" />
            Só com telefone
          </label>
          <div className="ml-auto flex gap-2">
            {hasFilters && (
              <Link href="/app/contatos" className="btn-ghost py-2">Limpar</Link>
            )}
            <button className="btn-primary py-2">Aplicar</button>
          </div>
        </div>
      </form>

      <p className="mb-3 text-sm text-ink-500">
        {total.toLocaleString("pt-PT")} empresa{total === 1 ? "" : "s"}
        {hasFilters ? " com estes filtros" : ""}
      </p>

      {summary.total === 0 ? (
        <p className="rounded-2xl border border-dashed border-ink-200 px-4 py-14 text-center text-sm text-ink-500">
          Ainda não há contatos. Faça uma pesquisa e as empresas encontradas ficam guardadas aqui.{" "}
          <Link href="/app/pesquisa" className="font-medium text-signal-600 hover:underline">Ir para a pesquisa</Link>
        </p>
      ) : rows.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-ink-200 px-4 py-10 text-center text-sm text-ink-500">
          Nenhuma empresa com estes filtros.
        </p>
      ) : (
        <div className="card overflow-hidden">
          <ul className="divide-y divide-ink-100">
            {rows.map((b) => (
              <li key={b.id}>
                <Link
                  href={`/app/empresa/${b.id}`}
                  className="flex flex-col gap-3 px-4 py-4 hover:bg-ink-50 sm:flex-row sm:items-center sm:gap-5 md:px-5"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-4">
                    <ScorePill score={b.score} />
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-2 truncate font-medium">
                        <span className="truncate">{b.name}</span>
                        {b.is_demo ? <DemoTag /> : null}
                      </p>
                      <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-500">
                        <span>{[b.niche, b.city].filter(Boolean).join(" · ")}</span>
                        {b.phone && (
                          <span className="inline-flex items-center gap-1"><Phone className="h-3 w-3" />{b.phone}</span>
                        )}
                        {b.website && b.status !== "social" && (
                          <span className="inline-flex items-center gap-1">
                            <Globe className="h-3 w-3" />
                            {b.website.replace(/^https?:\/\/(www\.)?/, "").slice(0, 32)}
                          </span>
                        )}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 pl-[60px] sm:pl-0">
                    <Stars rating={b.rating} count={Number(b.review_count)} />
                    <DiagBadge status={b.status} platform={b.social_platform} />
                    {b.lead_stage && (
                      <span className="rounded-full bg-ink-900 px-2.5 py-0.5 text-xs text-white">
                        {stageLabel(b.lead_stage)}
                        {b.lead_assignee_name && user.role === "owner" ? ` · ${b.lead_assignee_name.split(" ")[0]}` : ""}
                      </span>
                    )}
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}

      {pages > 1 && (
        <nav className="mt-6 flex flex-wrap items-center justify-center gap-2 text-sm" aria-label="Páginas">
          {page > 1 && <Link href={`/app/contatos${qs({ p: String(page - 1) })}`} className="btn-ghost px-3 py-1.5">Anterior</Link>}
          <span className="px-2 text-ink-500">Página {page} de {pages}</span>
          {page < pages && <Link href={`/app/contatos${qs({ p: String(page + 1) })}`} className="btn-ghost px-3 py-1.5">Seguinte</Link>}
        </nav>
      )}
    </>
  );
}
