import "server-only";
import { all, batch, get, run } from "./db";
import type { User } from "./auth";
import { refreshPlace, searchPlaces, type FoundBusiness, type SearchDepth } from "./places";
import { searchOsm } from "./osm";
import { demoSearch, type DemoBusiness } from "./demo";
import { diagnoseWebsite, socialPlatformOf, type DiagnosisResult } from "./diagnose";
import { computeScore } from "./score";
import { getSetting, SETTING_KEYS } from "./settings";
import type { DiagStatus, ScoreItem, Stage } from "./constants";
import { ANY_NICHE, isAnyNiche } from "./niche";
import type { Country } from "./country";

export type BusinessRow = {
  id: number;
  place_id: string;
  name: string;
  address: string | null;
  city: string | null;
  niche: string | null;
  phone: string | null;
  website: string | null;
  rating: number | null;
  review_count: number;
  category: string | null;
  maps_url: string | null;
  is_demo: number;
  business_status: string | null;
  verified_at: string | null;
  status: DiagStatus | null;
  https: number | null;
  load_ms: number | null;
  mobile_friendly: number | null;
  pagespeed_score: number | null;
  social_platform: string | null;
  issues: string | null;
  checked_at: string | null;
  score: number | null;
  breakdown: string | null;
  lead_id: number | null;
  lead_stage: Stage | null;
  lead_assigned_to: number | null;
  lead_assignee_name: string | null;
  country: Country;
};

export const parseIssues = (s: string | null): string[] => (s ? (JSON.parse(s) as string[]) : []);
export const parseBreakdown = (s: string | null): ScoreItem[] => (s ? (JSON.parse(s) as ScoreItem[]) : []);

const BUSINESS_SELECT = `
  SELECT b.*, d.status, d.https, d.load_ms, d.mobile_friendly, d.pagespeed_score, d.social_platform, d.issues, d.checked_at,
         s.score, s.breakdown,
         l.id AS lead_id, l.stage AS lead_stage, l.assigned_to AS lead_assigned_to, u.name AS lead_assignee_name
  FROM businesses b
  LEFT JOIN diagnostics d ON d.business_id = b.id
  LEFT JOIN scores s ON s.business_id = b.id
  LEFT JOIN leads l ON l.business_id = b.id
  LEFT JOIN users u ON u.id = l.assigned_to`;

// ---------------- permissões ----------------

/** O dono vê tudo; o funcionário vê empresas das suas pesquisas e os leads atribuídos a si. */
export async function canAccessBusiness(user: User, businessId: number) {
  if (user.role === "owner") return true;
  const row = await get(
    `SELECT 1 FROM search_results sr JOIN searches s ON s.id = sr.search_id
       WHERE sr.business_id = ? AND s.user_id = ?
     UNION
     SELECT 1 FROM leads WHERE business_id = ? AND assigned_to = ?`,
    [businessId, user.id, businessId, user.id],
  );
  return !!row;
}

export async function canAccessSearch(user: User, searchId: number) {
  if (user.role === "owner") return true;
  return !!(await get(`SELECT 1 FROM searches WHERE id = ? AND user_id = ?`, [searchId, user.id]));
}

export async function canAccessLead(user: User, leadId: number) {
  if (user.role === "owner") return true;
  return !!(await get(`SELECT 1 FROM leads WHERE id = ? AND assigned_to = ?`, [leadId, user.id]));
}

// ---------------- pesquisa + diagnóstico + pontuação ----------------

async function saveDiagnosis(businessId: number, d: DiagnosisResult) {
  await run(
    `INSERT INTO diagnostics (business_id, status, https, load_ms, mobile_friendly, pagespeed_score, social_platform, issues, checked_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
     ON CONFLICT(business_id) DO UPDATE SET
       status = excluded.status, https = excluded.https, load_ms = excluded.load_ms, mobile_friendly = excluded.mobile_friendly,
       pagespeed_score = excluded.pagespeed_score, social_platform = excluded.social_platform, issues = excluded.issues,
       checked_at = excluded.checked_at`,
    [
      businessId,
      d.status,
      d.https === null ? null : d.https ? 1 : 0,
      d.loadMs,
      d.mobileFriendly === null ? null : d.mobileFriendly ? 1 : 0,
      d.pagespeedScore,
      d.socialPlatform,
      JSON.stringify(d.issues),
    ],
  );
}

async function rescore(businessId: number) {
  const b = await get<BusinessRow>(`${BUSINESS_SELECT} WHERE b.id = ?`, [businessId]);
  if (!b || !b.status) return;
  const { score, breakdown } = computeScore({
    status: b.status,
    issues: parseIssues(b.issues),
    socialPlatform: b.social_platform,
    rating: b.rating,
    reviewCount: Number(b.review_count),
    phone: b.phone,
  });
  await run(
    `INSERT INTO scores (business_id, score, breakdown, computed_at) VALUES (?, ?, ?, datetime('now'))
     ON CONFLICT(business_id) DO UPDATE SET score = excluded.score, breakdown = excluded.breakdown, computed_at = excluded.computed_at`,
    [businessId, score, JSON.stringify(breakdown)],
  );
}

export async function runSearch(user: User, nicheRaw: string, cityRaw: string, depth: SearchDepth = "maxima", country: Country = "PT") {
  const niche = nicheRaw.trim().replace(/\s+/g, " ");
  const anyNiche = isAnyNiche(niche);
  const city = cityRaw.trim().replace(/\s+/g, " ");
  const placesKey = await getSetting(SETTING_KEYS.googlePlaces);

  let found: Array<FoundBusiness | DemoBusiness>;
  let source = "google" as "google" | "demo";
  let requests = 0;
  // Google se houver chave; se não houver ou se falhar (ex.: quota diária esgotada) → OpenStreetMap (grátis).
  // A coluna "source" só aceita google|demo: dados OSM são reais, ficam como "google" (não-demo).
  let googleError: Error | null = null;
  found = [];
  // Só para testes automáticos locais: empresas fictícias, sem rede.
  if (process.env.LEADRADAR_FAKE_SEARCH === "1" && !process.env.VERCEL) {
    found = demoSearch(niche, city, 40);
    source = "demo";
  } else if (placesKey) {
    try {
      ({ businesses: found, requests } = await searchPlaces(placesKey, niche, city, depth, country));
    } catch (e) {
      googleError = e as Error;
    }
  }
  if (!found.length && source !== "demo") {
    try {
      const osm = await searchOsm(niche, city, country);
      found = osm.businesses;
      requests += osm.requests;
    } catch (e) {
      throw new Error(googleError ? `Google: ${googleError.message} | OpenStreetMap: ${(e as Error).message}` : (e as Error).message);
    }
  }

  const { lastId: searchId } = await run(
    `INSERT INTO searches (user_id, niche, city, country, source, result_count) VALUES (?, ?, ?, ?, ?, ?)`,
    [user.id, niche, city, country, source, found.length],
  );

  // 1) Guarda as empresas e liga-as à pesquisa, em lotes (poucas idas à base de dados).
  for (let i = 0; i < found.length; i += 80) {
    await batch(
      found.slice(i, i + 80).flatMap((b) => [
        {
          sql: `INSERT INTO businesses (place_id, name, address, city, niche, phone, website, rating, review_count, category, maps_url, is_demo, country, tenant_id, business_status, verified_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
                ON CONFLICT(place_id) DO UPDATE SET
                  name = excluded.name, address = excluded.address, phone = excluded.phone, website = excluded.website,
                  rating = excluded.rating, review_count = excluded.review_count, category = excluded.category,
                  maps_url = excluded.maps_url, country = excluded.country,
                  business_status = excluded.business_status, verified_at = excluded.verified_at, updated_at = datetime('now')`,
          args: [b.placeId, b.name, b.address, city, anyNiche ? b.category ?? ANY_NICHE : niche, b.phone, b.website, b.rating, b.reviewCount, b.category, b.mapsUrl, source === "demo" ? 1 : 0, country, null, isGooglePlaceId(b.placeId) ? "OPERATIONAL" : null],
        },
        {
          sql: `INSERT OR IGNORE INTO search_results (search_id, business_id) SELECT ?, id FROM businesses WHERE place_id = ?`,
          args: [searchId, b.placeId],
        },
      ]),
    );
  }

  // 2) Diagnósticos com mais de 7 dias são refeitos.
  await run(
    `DELETE FROM diagnostics WHERE checked_at < datetime('now', '-7 days')
       AND business_id IN (SELECT business_id FROM search_results WHERE search_id = ?)`,
    [searchId],
  );

  // 3) O que não precisa de abrir o site é diagnosticado já (sem site, só redes sociais, dados demo).
  //    Os sites próprios ficam pendentes e são analisados em lotes pela página de resultados (diagnosePending).
  const demoByPlace = new Map(
    found.filter((b): b is DemoBusiness => "demoDiagnosis" in b).map((b) => [b.placeId, b.demoDiagnosis]),
  );
  const todo = await all<PendingRow & { place_id: string }>(
    `SELECT b.id, b.place_id, b.website, b.rating, b.review_count, b.phone FROM businesses b
     JOIN search_results sr ON sr.business_id = b.id AND sr.search_id = ?
     LEFT JOIN diagnostics d ON d.business_id = b.id WHERE d.business_id IS NULL`,
    [searchId],
  );
  const quick: Array<{ b: PendingRow; d: DiagnosisResult }> = [];
  for (const b of todo) {
    const demo = demoByPlace.get(b.place_id);
    if (demo) quick.push({ b, d: demo });
    else if (!b.website || socialPlatformOf(b.website)) quick.push({ b, d: await diagnoseWebsite(b.website) });
  }
  for (let i = 0; i < quick.length; i += 60) {
    await batch(quick.slice(i, i + 60).flatMap(({ b, d }) => diagnosisStatements(b, d)));
  }

  return { searchId, source, count: found.length, requests };
}

type PendingRow = { id: number; website: string | null; rating: number | null; review_count: number; phone: string | null };

/** Instruções para guardar um diagnóstico e a respetiva pontuação. */
function diagnosisStatements(b: PendingRow, d: DiagnosisResult) {
  const { score, breakdown } = computeScore({
    status: d.status,
    issues: d.issues,
    socialPlatform: d.socialPlatform,
    rating: b.rating,
    reviewCount: Number(b.review_count),
    phone: b.phone,
  });
  const bool = (v: boolean | null) => (v === null ? null : v ? 1 : 0);
  return [
    {
      sql: `INSERT INTO diagnostics (business_id, status, https, load_ms, mobile_friendly, pagespeed_score, social_platform, issues, checked_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
            ON CONFLICT(business_id) DO UPDATE SET
              status = excluded.status, https = excluded.https, load_ms = excluded.load_ms, mobile_friendly = excluded.mobile_friendly,
              pagespeed_score = excluded.pagespeed_score, social_platform = excluded.social_platform, issues = excluded.issues,
              checked_at = excluded.checked_at`,
      args: [b.id, d.status, bool(d.https), d.loadMs, bool(d.mobileFriendly), d.pagespeedScore, d.socialPlatform, JSON.stringify(d.issues)],
    },
    {
      sql: `INSERT INTO scores (business_id, score, breakdown, computed_at) VALUES (?, ?, ?, datetime('now'))
            ON CONFLICT(business_id) DO UPDATE SET score = excluded.score, breakdown = excluded.breakdown, computed_at = excluded.computed_at`,
      args: [b.id, score, JSON.stringify(breakdown)],
    },
  ];
}

export async function pendingCount(searchId: number) {
  const r = await get<{ n: number }>(
    `SELECT COUNT(*) AS n FROM search_results sr LEFT JOIN diagnostics d ON d.business_id = sr.business_id
     WHERE sr.search_id = ? AND d.business_id IS NULL`,
    [searchId],
  );
  return Number(r?.n ?? 0);
}

/** Analisa um lote de sites pendentes de uma pesquisa (a página de resultados chama isto repetidamente). */
export async function diagnosePending(searchId: number, size = 16) {
  const rows = await all<PendingRow>(
    `SELECT b.id, b.website, b.rating, b.review_count, b.phone FROM businesses b
     JOIN search_results sr ON sr.business_id = b.id AND sr.search_id = ?
     LEFT JOIN diagnostics d ON d.business_id = b.id
     WHERE d.business_id IS NULL ORDER BY b.review_count DESC LIMIT ?`,
    [searchId, size],
  );
  const results = await Promise.all(rows.map(async (b) => ({ b, d: await diagnoseWebsite(b.website, undefined, 9_000) })));
  await batch(results.flatMap(({ b, d }) => diagnosisStatements(b, d)));
  return pendingCount(searchId);
}

/** Reanálise completa (inclui PageSpeed, se houver chave). */
export async function rediagnose(businessId: number) {
  const b = await get<BusinessRow>(`SELECT * FROM businesses WHERE id = ?`, [businessId]);
  if (!b) return;
  if (b.is_demo) {
    await run(`UPDATE diagnostics SET checked_at = datetime('now') WHERE business_id = ?`, [businessId]);
  } else {
    const key = await getSetting(SETTING_KEYS.pagespeed);
    await saveDiagnosis(businessId, await diagnoseWebsite(b.website, key));
  }
  await rescore(businessId);
}

// ---------------- re-verificação dos contactos ----------------
/** Contactos verificados há mais dias do que isto contam como desatualizados. */
export const STALE_DAYS = 30;
/** Máximo de empresas re-verificadas por clique (cada uma é um pedido pago à Google). */
export const REVERIFY_BATCH = 25;
/** Só os IDs da Google se podem re-consultar (os do OpenStreetMap e da demonstração não). */
export const isGooglePlaceId = (id: string) => !id.startsWith("osm:") && !id.startsWith("demo:");
/** Condição SQL: empresa real, de origem Google, nunca verificada ou verificada há mais de STALE_DAYS. */
export const STALE_SQL = `(b.is_demo = 0 AND b.place_id NOT LIKE 'osm:%' AND b.place_id NOT LIKE 'demo:%'
  AND COALESCE(b.verified_at, b.updated_at) < datetime('now', '-${STALE_DAYS} days'))`;
/** Condição SQL: esconde as empresas que a Google diz estarem fechadas ou que já não existem. */
export const OPEN_SQL = `(b.business_status IS NULL OR b.business_status = 'OPERATIONAL')`;
export type ReverifyResult = { checked: number; updated: number; closed: number; failed: number; error?: string };
/** Re-consulta a Google e atualiza telefone, site, avaliação e estado (fechada → deixa de aparecer nas listas). */
export async function reverifyBusinesses(businessIds: number[]): Promise<ReverifyResult> {
  const out: ReverifyResult = { checked: 0, updated: 0, closed: 0, failed: 0 };
  const key = await getSetting(SETTING_KEYS.googlePlaces);
  if (!key) return { ...out, error: "Falta a chave da Google Places nas Configurações." };
  const ids = businessIds.slice(0, REVERIFY_BATCH);
  const rows = ids.length
    ? await all<{ id: number; place_id: string; phone: string | null; website: string | null }>(
        `SELECT id, place_id, phone, website FROM businesses WHERE is_demo = 0 AND id IN (${ids.map(() => "?").join(",")})`,
        ids,
      )
    : [];
  for (let i = 0; i < rows.length; i += 5) {
    await Promise.all(
      rows.slice(i, i + 5).map(async (b) => {
        if (!isGooglePlaceId(b.place_id)) return;
        out.checked++;
        const r = await refreshPlace(key, b.place_id);
        if (r.state === "error") {
          out.failed++;
          out.error = r.message;
          return;
        }
        if (r.state === "gone") {
          out.closed++;
          await run(`UPDATE businesses SET business_status = 'NOT_FOUND', verified_at = datetime('now') WHERE id = ?`, [b.id]);
          return;
        }
        if (r.status !== "OPERATIONAL") out.closed++;
        if (r.phone !== b.phone || r.website !== b.website) out.updated++;
        await run(
          `UPDATE businesses SET business_status = ?, phone = ?, website = ?, rating = ?, review_count = ?,
             verified_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`,
          [r.status, r.phone, r.website, r.rating, r.reviewCount, b.id],
        );
        // Se o site mudou, o diagnóstico antigo já não vale: apaga-se para ser refeito.
        if (r.website !== b.website) {
          await run(`DELETE FROM diagnostics WHERE business_id = ?`, [b.id]);
          await rescore(b.id);
        }
      }),
    );
  }
  return out;
}
// ---------------- leitura ----------------

export type ResultFilters = { status?: string; minScore?: number; sort?: "score" | "rating" | "reviews" | "name"; page?: number; pageSize?: number };

export async function getSearchResults(searchId: number, f: ResultFilters = {}) {
  const where: string[] = [`b.id IN (SELECT business_id FROM search_results WHERE search_id = ?)`, OPEN_SQL];
  const args: (string | number)[] = [searchId];
  if (f.status && ["none", "social", "weak", "ok", "error"].includes(f.status)) {
    where.push(`d.status = ?`);
    args.push(f.status);
  }
  if (f.minScore) {
    where.push(`s.score >= ?`);
    args.push(f.minScore);
  }
  const order =
    f.sort === "rating" ? "b.rating DESC NULLS LAST" :
    f.sort === "reviews" ? "b.review_count DESC" :
    f.sort === "name" ? "lower(b.name) ASC" :
    "s.score DESC NULLS LAST, b.review_count DESC";
  const limit = f.pageSize ? ` LIMIT ${Math.floor(f.pageSize)} OFFSET ${Math.max(0, ((f.page ?? 1) - 1) * f.pageSize)}` : "";
  return all<BusinessRow>(`${BUSINESS_SELECT} WHERE ${where.join(" AND ")} ORDER BY ${order}, b.id${limit}`, args);
}

export async function countSearchResults(searchId: number, f: ResultFilters = {}) {
  const where: string[] = [`sr.search_id = ?`, `sr.business_id IN (SELECT b.id FROM businesses b WHERE ${OPEN_SQL})`];
  const args: (string | number)[] = [searchId];
  if (f.status && ["none", "social", "weak", "ok", "error"].includes(f.status)) {
    where.push(`d.status = ?`);
    args.push(f.status);
  }
  if (f.minScore) {
    where.push(`s.score >= ?`);
    args.push(f.minScore);
  }
  const r = await get<{ n: number }>(
    `SELECT COUNT(*) AS n FROM search_results sr
     LEFT JOIN diagnostics d ON d.business_id = sr.business_id
     LEFT JOIN scores s ON s.business_id = sr.business_id
     WHERE ${where.join(" AND ")}`,
    args,
  );
  return Number(r?.n ?? 0);
}

export async function getBusiness(id: number) {
  return get<BusinessRow>(`${BUSINESS_SELECT} WHERE b.id = ?`, [id]);
}

export type SearchRow = {
  id: number;
  niche: string;
  city: string;
  country: Country;
  source: "google" | "demo";
  result_count: number;
  created_at: string;
  user_name: string;
  hot: number;
};

export async function listSearches(user: User, limit = 50) {
  return all<SearchRow>(
    `SELECT s.*, u.name AS user_name,
       (SELECT COUNT(*) FROM search_results sr JOIN scores sc ON sc.business_id = sr.business_id
         WHERE sr.search_id = s.id AND sc.score >= 70) AS hot
     FROM searches s JOIN users u ON u.id = s.user_id
     ${user.role === "owner" ? "WHERE u.kind = 'team'" : "WHERE s.user_id = ?"}
     ORDER BY s.created_at DESC, s.id DESC LIMIT ${limit}`,
    user.role === "owner" ? [] : [user.id],
  );
}

export async function getSearch(id: number) {
  return get<SearchRow>(
    `SELECT s.*, u.name AS user_name, 0 AS hot FROM searches s JOIN users u ON u.id = s.user_id WHERE s.id = ?`,
    [id],
  );
}

// ---------------- leads / CRM ----------------

export type LeadRow = {
  id: number;
  business_id: number;
  stage: Stage;
  assigned_to: number | null;
  assignee_name: string | null;
  next_followup: string | null;
  deal_value: number | null;
  updated_at: string;
  name: string;
  city: string | null;
  phone: string | null;
  score: number | null;
  status: DiagStatus | null;
  last_note: string | null;
};

export async function listLeads(user: User, assignee?: number) {
  const where: string[] = [];
  const args: number[] = [];
  if (user.role !== "owner") {
    where.push("l.assigned_to = ?");
    args.push(user.id);
  } else {
    where.push("b.tenant_id IS NULL"); // o funil do dono não inclui os leads dos assinantes
  }
  if (user.role === "owner" && assignee) {
    where.push("l.assigned_to = ?");
    args.push(assignee);
  }
  return all<LeadRow>(
    `SELECT l.*, u.name AS assignee_name, b.name, b.city, b.phone, s.score, d.status,
       (SELECT content FROM interactions i WHERE i.lead_id = l.id AND i.type = 'note' ORDER BY i.id DESC LIMIT 1) AS last_note
     FROM leads l
     JOIN businesses b ON b.id = l.business_id
     LEFT JOIN users u ON u.id = l.assigned_to
     LEFT JOIN scores s ON s.business_id = b.id
     LEFT JOIN diagnostics d ON d.business_id = b.id
     ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
     ORDER BY l.updated_at DESC`,
    args,
  );
}

export async function ensureLead(user: User, businessId: number): Promise<number> {
  const existing = await get<{ id: number }>(`SELECT id FROM leads WHERE business_id = ?`, [businessId]);
  if (existing) return Number(existing.id);
  const { lastId } = await run(
    `INSERT INTO leads (business_id, assigned_to, stage) VALUES (?, ?, 'contactado')`,
    [businessId, user.id],
  );
  await logInteraction(lastId, user.id, "stage", "Lead criado na fase Contactado");
  return lastId;
}

export async function logInteraction(leadId: number, userId: number, type: "note" | "stage" | "message" | "assign", content: string) {
  await run(`INSERT INTO interactions (lead_id, user_id, type, content) VALUES (?, ?, ?, ?)`, [leadId, userId, type, content]);
  await run(`UPDATE leads SET updated_at = datetime('now') WHERE id = ?`, [leadId]);
}

export async function getLeadByBusiness(businessId: number) {
  return get<{ id: number; stage: Stage; assigned_to: number | null; next_followup: string | null; deal_value: number | null }>(
    `SELECT id, stage, assigned_to, next_followup, deal_value FROM leads WHERE business_id = ?`,
    [businessId],
  );
}

export async function getInteractions(leadId: number) {
  return all<{ id: number; type: string; content: string; created_at: string; user_name: string }>(
    `SELECT i.*, u.name AS user_name FROM interactions i JOIN users u ON u.id = i.user_id
     WHERE i.lead_id = ? ORDER BY i.id DESC`,
    [leadId],
  );
}

export async function getMessages(businessId: number) {
  return all<{ id: number; channel: string; locale: string; subject: string | null; content: string; ai: number; created_at: string; user_name: string }>(
    `SELECT m.*, u.name AS user_name FROM messages m JOIN users u ON u.id = m.user_id
     WHERE m.business_id = ? ORDER BY m.id DESC LIMIT 10`,
    [businessId],
  );
}

// ---------------- painel ----------------

export async function dashboardStats(user: User) {
  const own = user.role !== "owner";
  // O dono vê a equipa toda, mas não os dados dos assinantes.
  const leadWhere = own ? "WHERE l.assigned_to = ?" : "WHERE l.business_id IN (SELECT id FROM businesses WHERE tenant_id IS NULL)";
  const leadArgs = own ? [user.id] : [];

  const byStage = await all<{ stage: Stage; n: number }>(
    `SELECT stage, COUNT(*) AS n FROM leads l ${leadWhere} GROUP BY stage`,
    leadArgs,
  );
  const searches = await get<{ n: number; businesses: number }>(
    `SELECT COUNT(DISTINCT s.id) AS n, COUNT(DISTINCT sr.business_id) AS businesses
     FROM searches s LEFT JOIN search_results sr ON sr.search_id = s.id
     ${own ? "WHERE s.user_id = ?" : "WHERE s.user_id IN (SELECT id FROM users WHERE kind = 'team')"}`,
    own ? [user.id] : [],
  );
  const hot = await all<BusinessRow>(
    `${BUSINESS_SELECT}
     WHERE l.id IS NULL ${own ? "" : "AND b.tenant_id IS NULL"} ${own ? "AND b.id IN (SELECT sr.business_id FROM search_results sr JOIN searches s ON s.id = sr.search_id WHERE s.user_id = ?)" : ""}
     ORDER BY s.score DESC NULLS LAST, b.review_count DESC LIMIT 6`,
    own ? [user.id] : [],
  );
  const followups = await all<LeadRow>(
    `SELECT l.*, b.name, b.city, b.phone, NULL AS assignee_name, NULL AS score, NULL AS status, NULL AS last_note
     FROM leads l JOIN businesses b ON b.id = l.business_id
     WHERE l.next_followup IS NOT NULL AND l.next_followup <= date('now', '+3 days')
       AND l.stage NOT IN ('ganho','perdido') ${own ? "AND l.assigned_to = ?" : "AND b.tenant_id IS NULL"}
     ORDER BY l.next_followup ASC LIMIT 8`,
    leadArgs,
  );
  const team = own
    ? []
    : await all<{ id: number; name: string; role: string; leads: number; won: number; searches: number; messages: number }>(
        `SELECT u.id, u.name, u.role,
           (SELECT COUNT(*) FROM leads WHERE assigned_to = u.id) AS leads,
           (SELECT COUNT(*) FROM leads WHERE assigned_to = u.id AND stage = 'ganho') AS won,
           (SELECT COUNT(*) FROM searches WHERE user_id = u.id) AS searches,
           (SELECT COUNT(*) FROM messages WHERE user_id = u.id) AS messages
         FROM users u WHERE u.active = 1 AND u.kind = 'team' ORDER BY won DESC, leads DESC`,
      );
  const wonValue = await get<{ v: number | null }>(
    `SELECT SUM(deal_value) AS v FROM leads l
     ${own ? "WHERE l.assigned_to = ? AND" : "WHERE l.business_id IN (SELECT id FROM businesses WHERE tenant_id IS NULL) AND"} l.stage = 'ganho'`,
    leadArgs,
  );

  return {
    byStage: Object.fromEntries(byStage.map((r) => [r.stage, Number(r.n)])) as Partial<Record<Stage, number>>,
    searches: Number(searches?.n ?? 0),
    businesses: Number(searches?.businesses ?? 0),
    hot,
    followups,
    team,
    wonValue: Number(wonValue?.v ?? 0),
  };
}

/** Empresas distintas contactadas por WhatsApp hoje (UTC) pelo utilizador. */
export async function whatsappSentToday(userId: number): Promise<number> {
  const r = await get<{ n: number }>(
    `SELECT COUNT(DISTINCT lead_id) AS n FROM interactions
      WHERE user_id = ? AND type = 'message' AND content LIKE 'Mensagem enviada por WhatsApp%' AND date(created_at) = date('now')`,
    [userId],
  );
  return r?.n ?? 0;
}
