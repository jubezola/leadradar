import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft, Globe, Phone } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { all } from "@/lib/db";
import { canAccessSearch, countSearchResults, getSearch, getSearchResults, pendingCount, type ResultFilters } from "@/lib/services";
import { DIAG_LABEL, stageLabel, type DiagStatus } from "@/lib/constants";
import { PageHeader } from "@/components/PageHeader";
import { DemoTag, DiagBadge, ScorePill, Stars } from "@/components/Badges";
import { DiagnosisProgress } from "@/components/DiagnosisProgress";

export const metadata = { title: "Resultados | LeadRadar" };
export const maxDuration = 300;

const PAGE_SIZE = 100;

const SORTS = ["score", "rating", "reviews", "name"] as const;

export default async function ResultsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const user = await requireUser();
  const id = Number((await params).id);
  if (!Number.isInteger(id) || !(await canAccessSearch(user, id))) notFound();
  const search = await getSearch(id);
  if (!search) notFound();

  const sp = await searchParams;
  const filters: ResultFilters = {
    status: sp.status || undefined,
    minScore: sp.min ? Number(sp.min) : undefined,
    sort: SORTS.find((x) => x === sp.sort) ?? "score",
  };
  const page = Math.max(1, Number(sp.p) || 1);
  const [rows, filteredTotal, pending, statusCounts] = await Promise.all([
    getSearchResults(id, { ...filters, page, pageSize: PAGE_SIZE }),
    countSearchResults(id, filters),
    pendingCount(id),
    all<{ status: string | null; n: number }>(
      `SELECT d.status, COUNT(*) AS n FROM search_results sr LEFT JOIN diagnostics d ON d.business_id = sr.business_id
       WHERE sr.search_id = ? GROUP BY d.status`,
      [id],
    ),
  ]);
  const counts: Record<string, number> = {};
  for (const r of statusCounts) counts[r.status ?? "?"] = Number(r.n);
  const pages = Math.max(1, Math.ceil(filteredTotal / PAGE_SIZE));
  const hasFilters = !!(filters.status || filters.minScore || sp.sort);
  const pageHref = (n: number) => {
    const q = new URLSearchParams();
    if (filters.status) q.set("status", filters.status);
    if (sp.min) q.set("min", sp.min);
    if (sp.sort) q.set("sort", sp.sort);
    if (n > 1) q.set("p", String(n));
    const qs = q.toString();
    return `/app/pesquisa/${id}${qs ? `?${qs}` : ""}`;
  };

  return (
    <>
      <Link href="/app/pesquisa" className="mb-4 inline-flex items-center gap-1 text-sm text-ink-500 hover:text-ink-800">
        <ChevronLeft className="h-4 w-4" /> Pesquisas
      </Link>
      <PageHeader
        title={`${search.niche} em ${search.city}${search.country === "BR" ? " · Brasil" : ""}`}
        subtitle={
          <span className="inline-flex flex-wrap items-center gap-2">
            {search.result_count} empresas encontradas {search.source === "demo" && <DemoTag />}
          </span>
        }
      />

      <DiagnosisProgress searchId={id} pending={pending} total={search.result_count} />

      <div className="mb-4 flex flex-wrap gap-2">
        {(["none", "social", "weak", "error", "ok"] as DiagStatus[]).map((st) =>
          counts[st] ? (
            <Link
              key={st}
              href={`/app/pesquisa/${id}?status=${st}`}
              className="rounded-full bg-white px-3 py-1 text-xs text-ink-600 ring-1 ring-ink-100 hover:ring-signal-300"
            >
              {DIAG_LABEL[st]} <span className="font-mono font-semibold">{counts[st]}</span>
            </Link>
          ) : null,
        )}
      </div>

      <form className="card mb-4 flex flex-wrap items-end gap-3 p-4" method="get">
        <div>
          <label className="label" htmlFor="status">Diagnóstico</label>
          <select id="status" name="status" defaultValue={filters.status ?? ""} className="input py-2">
            <option value="">Todos</option>
            {(Object.keys(DIAG_LABEL) as DiagStatus[]).map((k) => (
              <option key={k} value={k}>{DIAG_LABEL[k]}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="min">Pontuação mínima</label>
          <select id="min" name="min" defaultValue={sp.min ?? ""} className="input py-2">
            <option value="">Qualquer</option>
            <option value="70">70+ (quentes)</option>
            <option value="45">45+</option>
          </select>
        </div>
        <div>
          <label className="label" htmlFor="sort">Ordenar por</label>
          <select id="sort" name="sort" defaultValue={filters.sort} className="input py-2">
            <option value="score">Pontuação</option>
            <option value="rating">Avaliação</option>
            <option value="reviews">Nº de avaliações</option>
            <option value="name">Nome</option>
          </select>
        </div>
        <button className="btn-primary py-2">Aplicar</button>
        {hasFilters && (
          <Link href={`/app/pesquisa/${id}`} className="btn-ghost py-2">Limpar</Link>
        )}
      </form>

      {rows.length === 0 ? (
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
                      <p className="truncate font-medium">{b.name}</p>
                      <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-500">
                        {b.address && <span className="max-w-full truncate">{b.address}</span>}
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
          {page > 1 && <Link href={pageHref(page - 1)} className="btn-ghost px-3 py-1.5">Anterior</Link>}
          <span className="px-2 text-ink-500">
            Página {page} de {pages} · {filteredTotal} empresas
          </span>
          {page < pages && <Link href={pageHref(page + 1)} className="btn-ghost px-3 py-1.5">Seguinte</Link>}
        </nav>
      )}
    </>
  );
}
