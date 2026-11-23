import "server-only";
import { all, get } from "./db";
import type { User } from "./auth";
import { OPEN_SQL, STALE_SQL, type BusinessRow } from "./services";

export type ContactFilters = {
  q?: string;
  niche?: string;
  city?: string;
  status?: string;
  minScore?: number;
  phone?: boolean; // só com telefone
  funnel?: "fora" | "dentro"; // fora = ainda não contactadas
  sort?: "score" | "rating" | "reviews" | "name" | "recent";
  page?: number;
  pageSize?: number;
};

const STATUSES = ["none", "social", "weak", "ok", "error"];

/** Condições de acesso + filtros. O dono vê tudo; o funcionário só as empresas das suas pesquisas e os seus leads. */
function whereFor(user: User, f: ContactFilters) {
  const where: string[] = [OPEN_SQL]; // empresas fechadas não aparecem
  const args: (string | number)[] = [];
  if (user.role !== "owner") {
    where.push(`(b.id IN (SELECT sr.business_id FROM search_results sr JOIN searches se ON se.id = sr.search_id WHERE se.user_id = ?)
               OR b.id IN (SELECT business_id FROM leads WHERE assigned_to = ?))`);
    args.push(user.id, user.id);
  } else {
    where.push(`b.tenant_id IS NULL`); // os contatos do dono não incluem os dos assinantes
  }
  if (f.q) {
    where.push(`(b.name LIKE ? OR b.address LIKE ? OR b.phone LIKE ? OR b.website LIKE ?)`);
    const like = `%${f.q}%`;
    args.push(like, like, like, like);
  }
  if (f.niche) {
    where.push(`b.niche = ? COLLATE NOCASE`);
    args.push(f.niche);
  }
  if (f.city) {
    where.push(`b.city = ? COLLATE NOCASE`);
    args.push(f.city);
  }
  if (f.status && STATUSES.includes(f.status)) {
    where.push(`d.status = ?`);
    args.push(f.status);
  }
  if (f.minScore) {
    where.push(`s.score >= ?`);
    args.push(f.minScore);
  }
  if (f.phone) where.push(`b.phone IS NOT NULL AND b.phone <> ''`);
  if (f.funnel === "fora") where.push(`l.id IS NULL`);
  if (f.funnel === "dentro") where.push(`l.id IS NOT NULL`);
  return { sql: where.length ? `WHERE ${where.join(" AND ")}` : "", args };
}

const FROM = `
  FROM businesses b
  LEFT JOIN diagnostics d ON d.business_id = b.id
  LEFT JOIN scores s ON s.business_id = b.id
  LEFT JOIN leads l ON l.business_id = b.id
  LEFT JOIN users u ON u.id = l.assigned_to`;

const SELECT = `
  SELECT b.*, d.status, d.https, d.load_ms, d.mobile_friendly, d.pagespeed_score, d.social_platform, d.issues, d.checked_at,
         s.score, s.breakdown,
         l.id AS lead_id, l.stage AS lead_stage, l.assigned_to AS lead_assigned_to, u.name AS lead_assignee_name`;

function orderBy(sort: ContactFilters["sort"]) {
  switch (sort) {
    case "rating":
      return "b.rating DESC NULLS LAST, b.review_count DESC";
    case "reviews":
      return "b.review_count DESC";
    case "name":
      return "b.name COLLATE NOCASE ASC";
    case "recent":
      return "b.updated_at DESC";
    default:
      return "s.score DESC NULLS LAST, b.review_count DESC";
  }
}

export async function listContacts(user: User, f: ContactFilters) {
  const w = whereFor(user, f);
  const limit = f.pageSize ? ` LIMIT ${Math.floor(f.pageSize)} OFFSET ${Math.max(0, ((f.page ?? 1) - 1) * f.pageSize)}` : "";
  return all<BusinessRow & { niche: string | null; updated_at: string }>(
    `${SELECT} ${FROM} ${w.sql} ORDER BY ${orderBy(f.sort)}, b.id${limit}`,
    w.args,
  );
}

export async function countContacts(user: User, f: ContactFilters) {
  const w = whereFor(user, f);
  const r = await get<{ n: number }>(`SELECT COUNT(*) AS n ${FROM} ${w.sql}`, w.args);
  return Number(r?.n ?? 0);
}

/** Resumo para o topo da página (sobre todas as empresas a que o utilizador tem acesso). */
export async function contactsSummary(user: User) {
  const w = whereFor(user, {});
  const r = await get<{ total: number; hot: number; nosite: number; social: number; weak: number; untouched: number; stale: number }>(
    `SELECT COUNT(*) AS total,
       SUM(CASE WHEN ${STALE_SQL} THEN 1 ELSE 0 END) AS stale,
       SUM(CASE WHEN s.score >= 70 THEN 1 ELSE 0 END) AS hot,
       SUM(CASE WHEN d.status = 'none' THEN 1 ELSE 0 END) AS nosite,
       SUM(CASE WHEN d.status = 'social' THEN 1 ELSE 0 END) AS social,
       SUM(CASE WHEN d.status IN ('weak','error') THEN 1 ELSE 0 END) AS weak,
       SUM(CASE WHEN l.id IS NULL THEN 1 ELSE 0 END) AS untouched
     ${FROM} ${w.sql}`,
    w.args,
  );
  const facets = async (col: "niche" | "city") =>
    (
      await all<{ v: string; n: number }>(
        `SELECT b.${col} AS v, COUNT(*) AS n ${FROM} ${w.sql ? `${w.sql} AND` : "WHERE"} b.${col} IS NOT NULL
         GROUP BY b.${col} COLLATE NOCASE ORDER BY n DESC LIMIT 200`,
        w.args,
      )
    ).map((x) => ({ value: x.v, count: Number(x.n) }));
  const [niches, cities] = await Promise.all([facets("niche"), facets("city")]);
  return {
    total: Number(r?.total ?? 0),
    hot: Number(r?.hot ?? 0),
    nosite: Number(r?.nosite ?? 0),
    social: Number(r?.social ?? 0),
    weak: Number(r?.weak ?? 0),
    untouched: Number(r?.untouched ?? 0),
    stale: Number(r?.stale ?? 0),
    niches,
    cities,
  };
}

/** IDs dos contactos desatualizados a que o utilizador tem acesso, os mais antigos primeiro (e os já trabalhados no funil antes). */
export async function staleContactIds(user: User, limit: number) {
  const w = whereFor(user, {});
  const rows = await all<{ id: number }>(
    `SELECT b.id ${FROM} ${w.sql} AND ${STALE_SQL}
     ORDER BY (l.id IS NOT NULL) DESC, COALESCE(b.verified_at, b.updated_at) ASC LIMIT ${Math.floor(limit)}`,
    w.args,
  );
  return rows.map((r) => Number(r.id));
}
/** Pesquisa anterior igual (mesmo nicho + cidade) visível para o utilizador, para evitar gastar créditos. */
export async function findPreviousSearch(user: User, niche: string, city: string, country: string) {
  const args = [niche.trim(), city.trim(), country];
  return get<{ id: number; result_count: number; created_at: string; user_name: string }>(
    `SELECT s.id, s.result_count, s.created_at, u.name AS user_name FROM searches s JOIN users u ON u.id = s.user_id
     WHERE s.niche = ? COLLATE NOCASE AND s.city = ? COLLATE NOCASE AND s.country = ? AND s.result_count > 0
       AND s.created_at >= datetime('now', '-30 days')
       ${user.role === "owner" ? "AND u.kind = 'team'" : "AND s.user_id = ?"}
     ORDER BY s.id DESC LIMIT 1`,
    user.role === "owner" ? args : [...args, user.id],
  );
}

export function parseContactFilters(sp: Record<string, string | undefined>): ContactFilters {
  const sorts = ["score", "rating", "reviews", "name", "recent"] as const;
  return {
    q: sp.q?.trim().slice(0, 100) || undefined,
    niche: sp.nicho || undefined,
    city: sp.cidade || undefined,
    status: sp.status || undefined,
    minScore: sp.min ? Number(sp.min) || undefined : undefined,
    phone: sp.tel === "1",
    funnel: sp.funil === "fora" || sp.funil === "dentro" ? sp.funil : undefined,
    sort: sorts.find((s) => s === sp.sort) ?? "score",
    page: Math.max(1, Number(sp.p) || 1),
  };
}
