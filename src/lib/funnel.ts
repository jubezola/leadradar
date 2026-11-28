import "server-only";
import { advisoryLock, all, db, get, run, withTx, type InValue } from "./db";
import type { User } from "./auth";
import { runSearch, ensureLead, logInteraction, OPEN_SQL } from "./services";
import { socialPlatformOf } from "./diagnose";
import { classifyPhone, displayPhone, telLink, waLink } from "./phone";
import { callScript, firstMessage, followUpMessage, type MsgLead } from "./funnel-messages";
import type { Country } from "./country";
import type { SearchDepth } from "./places";

export const STAGES = ["encontrada", "escrita", "enviada", "respondida"] as const;
export type Etapa = (typeof STAGES)[number];
export const RESULTS = ["interessado", "reuniao", "sem_interesse"] as const;
export type Resultado = (typeof RESULTS)[number];

export class FunnelError extends Error {
  constructor(public status: number, msg: string) { super(msg); }
}

const DAY = 86_400_000;
const today = (t = Date.now()) => new Date(t).toISOString().slice(0, 10);

// ---------------- definições (o dono controla) ----------------

export type FunnelSettings = { limite_diario: number; dias_followup: number; assinatura: string };
const DEFAULTS: FunnelSettings = { limite_diario: 40, dias_followup: 3, assinatura: "{remetente}, y.e.s" };
const SKEYS: Record<keyof FunnelSettings, string> = { limite_diario: "FUNNEL_DAILY_LIMIT", dias_followup: "FUNNEL_FOLLOWUP_DAYS", assinatura: "FUNNEL_SIGNATURE" };

export async function getFunnelSettings(): Promise<FunnelSettings> {
  const rows = await all<{ key: string; value: string | null }>(`SELECT key, value FROM settings WHERE key IN (?, ?, ?)`, Object.values(SKEYS));
  const m = new Map(rows.map((r) => [r.key, r.value]));
  const num = (k: string, d: number) => { const n = Number(m.get(k)); return Number.isInteger(n) && n > 0 ? n : d; };
  return {
    limite_diario: num(SKEYS.limite_diario, DEFAULTS.limite_diario),
    dias_followup: num(SKEYS.dias_followup, DEFAULTS.dias_followup),
    assinatura: m.get(SKEYS.assinatura)?.trim() || DEFAULTS.assinatura,
  };
}

export async function saveFunnelSettings(patch: Partial<FunnelSettings>) {
  if (patch.limite_diario != null && (!Number.isInteger(patch.limite_diario) || patch.limite_diario < 1 || patch.limite_diario > 500)) throw new FunnelError(400, "Limite diário entre 1 e 500.");
  if (patch.dias_followup != null && (!Number.isInteger(patch.dias_followup) || patch.dias_followup < 1 || patch.dias_followup > 60)) throw new FunnelError(400, "Dias de follow-up entre 1 e 60.");
  if (patch.assinatura != null) {
    const s = patch.assinatura.trim();
    if (s.length < 2 || s.length > 60 || /https?:|www\./i.test(s)) throw new FunnelError(400, "Assinatura entre 2 e 60 caracteres, sem links.");
    patch.assinatura = s;
  }
  for (const k of Object.keys(patch) as (keyof FunnelSettings)[]) {
    await run(`INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`, [SKEYS[k], String(patch[k])]);
  }
  return getFunnelSettings();
}

/** Envios de hoje (UTC) da pessoa no funil e fora dele (WhatsApp registado no CRM original). */
export async function sendsToday(userId: number) {
  const r = await get<{ n: number }>(
    `SELECT COUNT(DISTINCT lead_id) AS n FROM interactions
      WHERE user_id = ? AND type = 'message' AND content LIKE 'Mensagem enviada por %' AND date(created_at) = date('now')`,
    [userId],
  );
  return Number(r?.n ?? 0);
}

// ---------------- campanhas ----------------

export type CampaignRow = {
  id: number; user_id: number; niche: string; city: string; country: Country; depth: SearchDepth; search_id: number | null;
  estado: "a_correr" | "concluida" | "cancelada" | "erro"; request_key: string; ignoradas: number; invalidas: number; com_site: number;
  cursor: number; total: number | null; tentativas: number; lock_until: number | null; erro: string | null; created_at: number; updated_at: number;
};

const DEPTHS: SearchDepth[] = ["normal", "alargada", "maxima"];

export async function startCampaign(user: User, input: { niche: string; city: string; country: string; depth: string; requestKey: string }) {
  const key = String(input.requestKey || "");
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(key)) throw new FunnelError(400, "Pedido inválido (request key).");
  const niche = String(input.niche || "").trim().replace(/\s+/g, " ");
  const city = String(input.city || "").trim().replace(/\s+/g, " ");
  if (niche.length < 2 || city.length < 2) throw new FunnelError(400, "Indique o nicho e a cidade.");
  if (niche.length > 80 || city.length > 80) throw new FunnelError(400, "Nicho ou cidade demasiado longos.");
  const country: Country = input.country === "BR" ? "BR" : "PT";
  const depth: SearchDepth = DEPTHS.includes(input.depth as SearchDepth) ? (input.depth as SearchDepth) : "normal";
  const rk = `${user.id}:${key}`;

  const existing = async () =>
    (await get<CampaignRow>(`SELECT * FROM funnel_campaigns WHERE request_key = ?`, [rk])) ??
    (await get<CampaignRow>(`SELECT * FROM funnel_campaigns WHERE user_id = ? AND estado = 'a_correr'`, [user.id]));
  const prev = await existing();
  if (prev) return { campanha: prev, existente: true };

  const recent = await get<{ n: number }>(`SELECT COUNT(*) AS n FROM funnel_campaigns WHERE user_id = ? AND created_at > ?`, [user.id, Date.now() - 60_000]);
  if (Number(recent?.n) >= 6) throw new FunnelError(429, "Demasiadas pesquisas seguidas. Espera um minuto.");

  const now = Date.now();
  // Os índices únicos (request_key e "uma a correr por pessoa") tornam o START idempotente, mesmo com pedidos simultâneos.
  const r = await run(
    `INSERT OR IGNORE INTO funnel_campaigns (user_id, niche, city, country, depth, estado, request_key, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'a_correr', ?, ?, ?)`,
    [user.id, niche, city, country, depth, rk, now, now],
  );
  if (!r.changes) return { campanha: (await existing())!, existente: true };
  return { campanha: (await get<CampaignRow>(`SELECT * FROM funnel_campaigns WHERE id = ?`, [r.lastId]))!, existente: false };
}

export async function loadCampaign(user: User, id: number) {
  const c = await get<CampaignRow>(`SELECT * FROM funnel_campaigns WHERE id = ?`, [id]);
  if (!c) throw new FunnelError(404, "Campanha não encontrada.");
  if (user.role !== "owner" && c.user_id !== user.id) throw new FunnelError(403, "Campanha de outra pessoa.");
  return c;
}

export async function cancelCampaign(user: User, id: number) {
  await loadCampaign(user, id);
  await run(`UPDATE funnel_campaigns SET estado = 'cancelada', updated_at = ? WHERE id = ? AND estado = 'a_correr'`, [Date.now(), id]);
}

const BATCH = 20;

async function isExcluded(placeId: string, e164: string) {
  return !!(await get(`SELECT 1 FROM funnel_exclusions WHERE key IN (?, ?)`, [`place:${placeId}`, `tel:${e164}`]));
}

/**
 * Um passo curto da pesquisa (cabe numa função serverless):
 *  1.º passo: corre a pesquisa do LeadRadar (Google Places, ou OpenStreetMap sem chave) — as mesmas chamadas de sempre.
 *  Passos seguintes: classifica e grava o próximo lote de empresas sem site com telefone válido.
 */
export async function searchStep(user: User, id: number) {
  const c0 = await loadCampaign(user, id);
  const now = Date.now();
  const claim = await run(
    `UPDATE funnel_campaigns SET lock_until = ? WHERE id = ? AND estado = 'a_correr' AND (lock_until IS NULL OR lock_until < ?)`,
    [now + 55_000, id, now],
  );
  if (!claim.changes) return c0;
  try {
    if (!c0.search_id) {
      const owner = await get<User>(`SELECT id, name, email, role, active, country FROM users WHERE id = ?`, [c0.user_id]);
      try {
        const { searchId } = await runSearch(owner!, c0.niche, c0.city, c0.depth, c0.country);
        const t = await get<{ n: number }>(`SELECT COUNT(*) AS n FROM search_results WHERE search_id = ?`, [searchId]);
        await run(`UPDATE funnel_campaigns SET search_id = ?, total = ?, erro = NULL, updated_at = ? WHERE id = ? AND estado = 'a_correr'`, [searchId, Number(t?.n ?? 0), Date.now(), id]);
      } catch (e) {
        const tries = c0.tentativas + 1;
        await run(
          `UPDATE funnel_campaigns SET tentativas = ?, estado = CASE WHEN CAST(? AS INTEGER) >= 3 THEN 'erro' ELSE estado END, erro = ?, updated_at = ? WHERE id = ? AND estado = 'a_correr'`,
          [tries, tries, String((e as Error).message || e).slice(0, 300), Date.now(), id],
        );
      }
      return (await loadCampaign(user, id));
    }

    const rows = await all<{ id: number; place_id: string; phone: string | null; website: string | null }>(
      `SELECT b.id, b.place_id, b.phone, b.website FROM search_results sr JOIN businesses b ON b.id = sr.business_id
       WHERE sr.search_id = ? AND ${OPEN_SQL} ORDER BY b.review_count DESC, b.id LIMIT ? OFFSET ?`,
      [c0.search_id, BATCH, c0.cursor],
    );
    let ignoradas = 0, invalidas = 0, comSite = 0;
    const ts = Date.now();
    for (const b of rows) {
      const social = b.website ? socialPlatformOf(b.website) : null;
      if (b.website && !social) { comSite++; continue; }
      const ph = classifyPhone(b.phone, c0.country);
      if (!ph) { invalidas++; continue; }
      if (await isExcluded(b.place_id, ph.e164)) { ignoradas++; continue; }
      // Já trabalhada no CRM por outra pessoa → não se contacta duas vezes.
      const crm = await get<{ assigned_to: number | null }>(`SELECT assigned_to FROM leads WHERE business_id = ?`, [b.id]);
      if (crm && crm.assigned_to !== c0.user_id) { ignoradas++; continue; }
      const r = await run(
        `INSERT OR IGNORE INTO funnel_leads (campanha_id, business_id, place_id, telefone_e164, tipo_tel, pais, site_tipo, atribuida_a, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, b.id, b.place_id, ph.e164, ph.tipo, ph.pais, social ? "so_redes" : "nenhum", c0.user_id, ts, ts],
      );
      if (!r.changes) ignoradas++;
    }
    const done = rows.length < BATCH;
    await run(
      `UPDATE funnel_campaigns SET cursor = cursor + ?, ignoradas = ignoradas + ?, invalidas = invalidas + ?, com_site = com_site + ?,
         estado = CASE WHEN CAST(? AS INTEGER) = 1 THEN 'concluida' ELSE estado END, updated_at = ? WHERE id = ? AND estado = 'a_correr'`,
      [rows.length, ignoradas, invalidas, comSite, done ? 1 : 0, ts, id],
    );
    return (await loadCampaign(user, id));
  } finally {
    await run(`UPDATE funnel_campaigns SET lock_until = NULL WHERE id = ?`, [id]);
  }
}

// ---------------- escrita (templates, custo zero) ----------------

type LeadJoin = FunnelLeadRow & { nome: string; cidade: string | null; niche: string | null; category: string | null; rating: number | null; review_count: number; maps_url: string | null; website: string | null; atribuida_nome: string | null; enviada_nome: string | null };

export function msgLead(l: LeadJoin): MsgLead {
  return {
    key: l.place_id, nome: l.nome, cidade: l.cidade, nicho: l.niche, categoria: l.category,
    avaliacao: l.rating == null ? null : Number(l.rating), n_avaliacoes: Number(l.review_count || 0),
    site_tipo: l.site_tipo, rede_social: l.website ? socialPlatformOf(l.website) : null, pais: l.pais,
  };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Escreve até `max` mensagens por escrever no âmbito da pessoa, com concorrência limitada e novas tentativas. */
export async function writeStep(user: User, max = 12, generate = firstMessage) {
  const now = Date.now();
  const scope = user.role === "owner" ? "" : "AND atribuida_a = ?";
  const ids = await all<{ id: number }>(
    `SELECT id FROM funnel_leads WHERE etapa = 'encontrada' AND falha_escrita IS NULL AND invalido = 0 AND excluida = 0
       AND (escrita_lock IS NULL OR escrita_lock < ?) ${scope} ORDER BY id LIMIT ?`,
    user.role === "owner" ? [now, max] : [now, user.id, max],
  );
  if (!ids.length) return 0;
  const claimed: number[] = [];
  for (const { id } of ids) {
    const r = await run(`UPDATE funnel_leads SET escrita_lock = ? WHERE id = ? AND (escrita_lock IS NULL OR escrita_lock < ?)`, [now + 30_000, id, now]);
    if (r.changes) claimed.push(id);
  }
  const s = await getFunnelSettings();
  let ok = 0, i = 0;
  await Promise.all(Array.from({ length: Math.min(4, claimed.length) }, async () => {
    while (i < claimed.length) {
      const id = claimed[i++];
      const l = await getLeadJoin(id);
      if (!l) continue;
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          const msg = generate(msgLead(l), { remetente: l.atribuida_nome || "", assinatura: s.assinatura }, l.variante);
          if (!msg) throw new Error("mensagem vazia");
          await run(
            `UPDATE funnel_leads SET mensagem = ?, mensagem_origem = 'template', etapa = 'escrita', falha_escrita = NULL, escrita_lock = NULL, updated_at = ?
             WHERE id = ? AND etapa = 'encontrada'`,
            [msg, Date.now(), id],
          );
          ok++;
          break;
        } catch (e) {
          if (attempt === 3) {
            await run(`UPDATE funnel_leads SET falha_escrita = ?, escrita_lock = NULL, updated_at = ? WHERE id = ?`, [String((e as Error).message || e).slice(0, 200), Date.now(), id]);
          } else await sleep(150 * 2 ** (attempt - 1));
        }
      }
    }
  }));
  return ok;
}

// ---------------- leitura ----------------

export type FunnelLeadRow = {
  id: number; campanha_id: number; business_id: number; place_id: string; telefone_e164: string; tipo_tel: "movel" | "fixo"; pais: "PT" | "BR";
  site_tipo: "nenhum" | "so_redes"; etapa: Etapa; resultado: Resultado | null; mensagem: string | null; mensagem_origem: "ia" | "template" | "editada" | null;
  variante: number; falha_escrita: string | null; canal: "whatsapp" | "chamada" | null; enviada_em: number | null; enviada_por: number | null;
  respondida_em: number | null; nota: string | null; followup_em: number | null; invalido: number; excluida: number; atribuida_a: number;
};

const LEAD_SELECT = `SELECT l.*, b.name AS nome, b.city AS cidade, b.niche, b.category, b.rating, b.review_count, b.maps_url, b.website,
    ua.name AS atribuida_nome, ue.name AS enviada_nome
  FROM funnel_leads l JOIN businesses b ON b.id = l.business_id
  JOIN users ua ON ua.id = l.atribuida_a LEFT JOIN users ue ON ue.id = l.enviada_por`;

async function getLeadJoin(id: number) {
  return get<LeadJoin>(`${LEAD_SELECT} WHERE l.id = ?`, [id]);
}

export async function loadLead(user: User, id: number) {
  const l = await getLeadJoin(id);
  if (!l) throw new FunnelError(404, "Lead não encontrado.");
  if (user.role !== "owner" && l.atribuida_a !== user.id) throw new FunnelError(403, "Este lead não te está atribuído.");
  return l;
}

const needsFollowUp = (l: FunnelLeadRow, dias: number, now = Date.now()) =>
  l.etapa === "enviada" && !l.followup_em && !l.excluida && l.enviada_em != null && now - Number(l.enviada_em) >= dias * DAY;

export type PublicLead = ReturnType<typeof publicLead>;

export function publicLead(l: LeadJoin, s: FunnelSettings) {
  const ml = msgLead(l);
  const ctx = { remetente: l.enviada_nome || l.atribuida_nome || "", assinatura: s.assinatura };
  const fu = needsFollowUp(l, s.dias_followup);
  const fuMsg = fu ? followUpMessage(ml, ctx) : null;
  return {
    id: Number(l.id), business_id: Number(l.business_id), campanha_id: Number(l.campanha_id), nome: l.nome,
    categoria: l.category || l.niche || "Negócio local", cidade: l.cidade, url_maps: l.maps_url,
    avaliacao: l.rating == null ? null : Number(l.rating), n_avaliacoes: Number(l.review_count || 0),
    site_tipo: l.site_tipo, rede_social: ml.rede_social, telefone_e164: l.telefone_e164, telefone: displayPhone(l.telefone_e164), tipo_tel: l.tipo_tel, pais: l.pais,
    etapa: l.etapa, resultado: l.resultado, mensagem: l.mensagem, mensagem_origem: l.mensagem_origem, falha_escrita: l.falha_escrita, canal: l.canal,
    enviada_em: l.enviada_em == null ? null : Number(l.enviada_em), nota: l.nota, followup_em: l.followup_em == null ? null : Number(l.followup_em),
    invalido: !!l.invalido, excluida: !!l.excluida, atribuida_a: Number(l.atribuida_a), atribuida_nome: l.atribuida_nome || "",
    followup: fu,
    wa: l.tipo_tel === "movel" && l.mensagem ? waLink(l.telefone_e164, l.mensagem) : null,
    tel: telLink(l.telefone_e164),
    guiao: l.tipo_tel === "fixo" && l.mensagem ? callScript(ml, ctx, l.mensagem) : null,
    followup_msg: fuMsg,
    followup_wa: fuMsg && l.tipo_tel === "movel" ? waLink(l.telefone_e164, fuMsg) : null,
  };
}

export type Scope = { campanha?: string; pessoa?: string };

async function resolveCampaign(user: User, sel?: string) {
  if (sel === "todas") return null;
  if (sel && /^\d+$/.test(sel)) return loadCampaign(user, Number(sel));
  return user.role === "owner"
    ? (await get<CampaignRow>(`SELECT * FROM funnel_campaigns ORDER BY id DESC LIMIT 1`)) ?? null
    : (await get<CampaignRow>(`SELECT * FROM funnel_campaigns WHERE user_id = ? ORDER BY id DESC LIMIT 1`, [user.id])) ?? null;
}

async function scopeWhere(user: User, q: Scope) {
  const where: string[] = [], args: InValue[] = [];
  if (user.role !== "owner") { where.push("l.atribuida_a = ?"); args.push(user.id); }
  else if (q.pessoa && /^\d+$/.test(q.pessoa)) { where.push("l.atribuida_a = ?"); args.push(Number(q.pessoa)); }
  const camp = await resolveCampaign(user, q.campanha);
  if (camp) { where.push("l.campanha_id = ?"); args.push(camp.id); }
  return { where, args, camp };
}

export async function publicCampaign(c: CampaignRow) {
  const autor = await get<{ name: string }>(`SELECT name FROM users WHERE id = ?`, [c.user_id]);
  return {
    id: Number(c.id), niche: c.niche, city: c.city, country: c.country, depth: c.depth, estado: c.estado, criada_por: Number(c.user_id), autor: autor?.name ?? "",
    ignoradas: Number(c.ignoradas), invalidas: Number(c.invalidas), com_site: Number(c.com_site), processadas: Number(c.cursor), total: c.total == null ? null : Number(c.total),
    obtida: c.search_id != null, erro: c.erro, created_at: Number(c.created_at),
  };
}

export async function funnelStats(user: User, q: Scope) {
  const { where, args, camp } = await scopeWhere(user, q);
  const s = await getFunnelSettings();
  const w = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const r = await get<Record<string, number>>(
    `SELECT COUNT(*) AS encontradas,
       COUNT(*) FILTER (WHERE etapa IN ('escrita','enviada','respondida')) AS escritas,
       COUNT(*) FILTER (WHERE etapa IN ('enviada','respondida')) AS enviadas,
       COUNT(*) FILTER (WHERE etapa = 'respondida') AS respostas,
       COUNT(*) FILTER (WHERE resultado = 'reuniao') AS reunioes,
       COUNT(*) FILTER (WHERE resultado = 'interessado') AS interessados,
       COUNT(*) FILTER (WHERE etapa = 'encontrada' AND falha_escrita IS NULL AND invalido = 0 AND excluida = 0) AS por_escrever,
       COUNT(*) FILTER (WHERE etapa = 'encontrada' AND falha_escrita IS NOT NULL) AS falhas_escrita,
       COUNT(*) FILTER (WHERE etapa = 'escrita' AND invalido = 0 AND excluida = 0) AS fila_envio,
       COUNT(*) FILTER (WHERE etapa = 'enviada' AND followup_em IS NULL AND excluida = 0 AND enviada_em <= ?) AS followups
     FROM funnel_leads l ${w}`,
    [Date.now() - s.dias_followup * DAY, ...args],
  );
  const counts = Object.fromEntries(Object.entries(r ?? {}).map(([k, v]) => [k, Number(v ?? 0)])) as Record<string, number>;
  const keys = ["encontradas", "escritas", "enviadas", "respostas", "reunioes", "interessados", "por_escrever", "falhas_escrita", "fila_envio", "followups"] as const;
  const typed = Object.fromEntries(keys.map((k) => [k, counts[k] ?? 0])) as Record<(typeof keys)[number], number>;
  return {
    counts: { ...typed, taxa: typed.enviadas ? typed.respostas / typed.enviadas : null },
    campanha: camp ? await publicCampaign(camp) : null,
    envios_hoje: await sendsToday(user.id),
    limite_diario: s.limite_diario,
  };
}

export type LeadQuery = Scope & { etapa?: string; so_etapa?: string; tipo?: string; resultado?: string; nome?: string; followup?: string; falha?: string; fila?: string; pagina?: string; limite?: string };

export async function listFunnelLeads(user: User, q: LeadQuery) {
  const { where, args } = await scopeWhere(user, q);
  const s = await getFunnelSettings();
  if (q.etapa && (STAGES as readonly string[]).includes(q.etapa)) {
    const from = STAGES.slice(STAGES.indexOf(q.etapa as Etapa));
    where.push(`l.etapa IN (${from.map(() => "?").join(",")})`); args.push(...from);
  }
  if (q.so_etapa && (STAGES as readonly string[]).includes(q.so_etapa)) { where.push("l.etapa = ?"); args.push(q.so_etapa); }
  if (q.tipo === "movel" || q.tipo === "fixo") { where.push("l.tipo_tel = ?"); args.push(q.tipo); }
  if (q.resultado && (RESULTS as readonly string[]).includes(q.resultado)) { where.push("l.resultado = ?"); args.push(q.resultado); }
  if (q.followup === "1") { where.push("l.etapa = 'enviada' AND l.followup_em IS NULL AND l.excluida = 0 AND l.enviada_em <= ?"); args.push(Date.now() - s.dias_followup * DAY); }
  if (q.falha === "1") where.push("l.etapa = 'encontrada' AND l.falha_escrita IS NOT NULL");
  if (q.fila === "1") where.push("l.etapa = 'escrita' AND l.invalido = 0 AND l.excluida = 0");
  if (q.nome) { where.push("b.name LIKE ? ESCAPE '\\'"); args.push(`%${String(q.nome).slice(0, 80).replace(/[\\%_]/g, (m) => "\\" + m)}%`); }
  const w = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const limit = Math.min(100, Math.max(1, Number(q.limite) || 50));
  const page = Math.max(0, Math.min(10_000, Number(q.pagina) || 0));
  const total = await get<{ n: number }>(`SELECT COUNT(*) AS n FROM funnel_leads l JOIN businesses b ON b.id = l.business_id ${w}`, args);
  const order = q.fila === "1" ? "(l.tipo_tel = 'movel') DESC, l.id ASC" : "l.id DESC";
  const rows = await all<LeadJoin>(`${LEAD_SELECT} ${w} ORDER BY ${order} LIMIT ${limit} OFFSET ${page * limit}`, args);
  return { total: Number(total?.n ?? 0), leads: rows.map((l) => publicLead(l, s)) };
}

export async function listCampaigns(user: User) {
  const rows = user.role === "owner"
    ? await all<CampaignRow>(`SELECT * FROM funnel_campaigns ORDER BY id DESC LIMIT 50`)
    : await all<CampaignRow>(`SELECT * FROM funnel_campaigns WHERE user_id = ? ORDER BY id DESC LIMIT 50`, [user.id]);
  return Promise.all(rows.map(publicCampaign));
}

// ---------------- ações sobre um lead (validadas aqui, no servidor) ----------------

async function addExclusion(l: FunnelLeadRow, motivo: string, userId: number) {
  for (const key of [`place:${l.place_id}`, `tel:${l.telefone_e164}`]) {
    await run(`INSERT OR IGNORE INTO funnel_exclusions (key, motivo, lead_id, created_by, created_at) VALUES (?, ?, ?, ?, ?)`, [key, motivo, l.id, userId, Date.now()]);
  }
}
const removeExclusion = (l: FunnelLeadRow, motivo: string) => run(`DELETE FROM funnel_exclusions WHERE lead_id = ? AND motivo = ?`, [l.id, motivo]);

async function set(id: number, fields: Record<string, InValue>) {
  const keys = Object.keys(fields);
  await run(`UPDATE funnel_leads SET ${keys.map((k) => `${k} = ?`).join(", ")}, updated_at = ? WHERE id = ?`, [...keys.map((k) => fields[k]), Date.now(), id]);
}

const STAGE_OF: Record<Resultado, "respondeu" | "reuniao" | "perdido"> = { interessado: "respondeu", reuniao: "reuniao", sem_interesse: "perdido" };

// As ações de cada pessoa correm numa transação com bloqueio por utilizador: dois cliques simultâneos (ou duas instâncias)
// nunca ultrapassam o limite diário.
function serial<T>(userId: number, fn: () => Promise<T>): Promise<T> {
  return withTx(async () => { await advisoryLock(userId); return fn(); });
}

export type Action = "edit" | "send" | "respond" | "followup" | "exclude" | "invalid" | "undo" | "assign" | "regenerate" | "retry";

export function leadAction(user: User, id: number, action: Action, body: Record<string, unknown> = {}) {
  return serial(user.id, async () => {
    const l = await loadLead(user, id);
    const s = await getFunnelSettings();
    const now = Date.now();
    const blocked = () => { if (l.excluida || l.invalido) throw new FunnelError(409, "Lead excluído ou com número inválido."); };
    const limit = async () => { if ((await sendsToday(user.id)) >= s.limite_diario) throw new FunnelError(429, `Atingiste o limite diário de ${s.limite_diario} envios.`); };

    switch (action) {
      case "edit": {
        if (l.etapa !== "encontrada" && l.etapa !== "escrita") throw new FunnelError(409, "A mensagem já foi enviada.");
        const m = String(body.mensagem ?? "").trim();
        if (m.length < 20 || m.length > 1000) throw new FunnelError(400, "A mensagem deve ter entre 20 e 1000 caracteres.");
        if (/https?:\/\/|www\./i.test(m)) throw new FunnelError(400, "Sem links na primeira mensagem.");
        await set(id, { mensagem: m, mensagem_origem: "editada", etapa: "escrita", falha_escrita: null });
        break;
      }
      case "regenerate": {
        if (l.etapa !== "encontrada" && l.etapa !== "escrita") throw new FunnelError(409, "A mensagem já foi enviada.");
        blocked();
        const variante = l.variante + 1;
        const msg = firstMessage(msgLead(l), { remetente: l.atribuida_nome || "", assinatura: s.assinatura }, variante);
        await set(id, { mensagem: msg, mensagem_origem: "template", variante, etapa: "escrita", falha_escrita: null });
        break;
      }
      case "retry": {
        if (l.etapa !== "encontrada") throw new FunnelError(409, "Este lead já tem mensagem.");
        await set(id, { falha_escrita: null, escrita_lock: null });
        break;
      }
      case "send": {
        blocked();
        if (l.etapa !== "escrita") throw new FunnelError(409, l.etapa === "encontrada" ? "Escreve a mensagem primeiro." : "Este lead já foi enviado.");
        const crm = await get<{ assigned_to: number | null }>(`SELECT assigned_to FROM leads WHERE business_id = ?`, [l.business_id]);
        if (crm && user.role !== "owner" && crm.assigned_to !== user.id) throw new FunnelError(409, "Esta empresa já está a ser trabalhada por outro membro da equipa.");
        await limit();
        const canal = l.tipo_tel === "movel" && body.canal !== "chamada" ? "whatsapp" : "chamada";
        await set(id, { etapa: "enviada", canal, enviada_em: now, enviada_por: user.id });
        await run(`INSERT INTO funnel_sends (lead_id, user_id, dia, kind, created_at) VALUES (?, ?, ?, 'primeira', ?)`, [id, user.id, today(now), now]);
        // Liga ao CRM do LeadRadar: cria o lead (fase Contactado) e regista o contacto (conta no limite diário).
        const crmId = await ensureLead(user, l.business_id);
        await logInteraction(crmId, user.id, "message", canal === "whatsapp"
          ? `Mensagem enviada por WhatsApp:\n${(l.mensagem ?? "").slice(0, 2000)}`
          : `Mensagem enviada por chamada para ${displayPhone(l.telefone_e164)}`);
        break;
      }
      case "respond": {
        const resultado = body.resultado as Resultado;
        if (!(RESULTS as readonly string[]).includes(resultado)) throw new FunnelError(400, "Resultado inválido.");
        if (l.etapa !== "enviada" && l.etapa !== "respondida") throw new FunnelError(409, "Só se regista resposta depois do envio.");
        const nota = body.nota == null ? l.nota : String(body.nota).trim().slice(0, 500) || null;
        if (l.resultado === "sem_interesse" && resultado !== "sem_interesse") { await removeExclusion(l, "sem_interesse"); await set(id, { excluida: 0 }); }
        await set(id, { etapa: "respondida", resultado, respondida_em: l.respondida_em ?? now, nota });
        if (resultado === "sem_interesse") { await addExclusion(l, "sem_interesse", user.id); await set(id, { excluida: 1 }); }
        const crm = await get<{ id: number; stage: string }>(`SELECT id, stage FROM leads WHERE business_id = ?`, [l.business_id]);
        if (crm && crm.stage !== STAGE_OF[resultado]) {
          await run(`UPDATE leads SET stage = ?, updated_at = datetime('now') WHERE id = ?`, [STAGE_OF[resultado], crm.id]);
          await logInteraction(crm.id, user.id, "stage", `Funil: ${resultado === "reuniao" ? "reunião marcada" : resultado === "interessado" ? "interessado" : "sem interesse"}${nota ? ` (${nota})` : ""}`);
        }
        break;
      }
      case "followup": {
        if (!needsFollowUp(l, s.dias_followup, now)) throw new FunnelError(409, "Este lead não precisa de follow-up (ou já teve um).");
        await limit();
        await set(id, { followup_em: now });
        await run(`INSERT INTO funnel_sends (lead_id, user_id, dia, kind, created_at) VALUES (?, ?, ?, 'followup', ?)`, [id, user.id, today(now), now]);
        const crm = await get<{ id: number }>(`SELECT id FROM leads WHERE business_id = ?`, [l.business_id]);
        if (crm) await logInteraction(crm.id, user.id, "note", "Follow-up enviado pelo funil.");
        break;
      }
      case "exclude": {
        if (l.excluida) break;
        await addExclusion(l, "nao_contactar", user.id);
        await set(id, { excluida: 1 });
        break;
      }
      case "invalid": {
        await addExclusion(l, "numero_invalido", user.id);
        await set(id, { invalido: 1 });
        break;
      }
      case "undo": {
        const what = String(body.what || "stage");
        if (what === "exclude") { await removeExclusion(l, "nao_contactar"); await set(id, { excluida: l.resultado === "sem_interesse" ? 1 : 0 }); break; }
        if (what === "invalid") { await removeExclusion(l, "numero_invalido"); await set(id, { invalido: 0 }); break; }
        if (what === "followup") {
          if (!l.followup_em) throw new FunnelError(409, "Nada para anular.");
          await run(`DELETE FROM funnel_sends WHERE id = (SELECT id FROM funnel_sends WHERE lead_id = ? AND kind = 'followup' ORDER BY id DESC LIMIT 1)`, [id]);
          await set(id, { followup_em: null });
          break;
        }
        if (l.etapa === "respondida") {
          if (l.resultado === "sem_interesse") { await removeExclusion(l, "sem_interesse"); await set(id, { excluida: 0 }); }
          await set(id, { etapa: "enviada", resultado: null, respondida_em: null });
          await run(`UPDATE leads SET stage = 'contactado', updated_at = datetime('now') WHERE business_id = ?`, [l.business_id]);
        } else if (l.etapa === "enviada") {
          await run(`DELETE FROM funnel_sends WHERE id = (SELECT id FROM funnel_sends WHERE lead_id = ? AND kind = 'primeira' ORDER BY id DESC LIMIT 1)`, [id]);
          // Retira o registo de envio de hoje (deixa de contar no limite diário).
          await run(
            `DELETE FROM interactions WHERE id = (SELECT i.id FROM interactions i JOIN leads cl ON cl.id = i.lead_id
               WHERE cl.business_id = ? AND i.type = 'message' AND i.content LIKE 'Mensagem enviada por %' ORDER BY i.id DESC LIMIT 1)`,
            [l.business_id],
          );
          await set(id, { etapa: "escrita", canal: null, enviada_em: null, enviada_por: null, followup_em: null });
        } else throw new FunnelError(409, "Nada para anular.");
        break;
      }
      case "assign": {
        if (user.role !== "owner") throw new FunnelError(403, "Só o dono pode reatribuir leads.");
        const to = await get<{ id: number; name: string }>(`SELECT id, name FROM users WHERE id = ? AND active = 1 AND kind = 'team'`, [Number(body.user_id) || 0]);
        if (!to) throw new FunnelError(400, "Utilizador inválido.");
        await set(id, { atribuida_a: to.id });
        const crm = await get<{ id: number }>(`SELECT id FROM leads WHERE business_id = ?`, [l.business_id]);
        if (crm) {
          await run(`UPDATE leads SET assigned_to = ? WHERE id = ?`, [to.id, crm.id]);
          await logInteraction(crm.id, user.id, "assign", `Atribuído a ${to.name}`);
        }
        break;
      }
      default:
        throw new FunnelError(400, "Ação desconhecida.");
    }
    return publicLead((await getLeadJoin(id))!, s);
  });
}

/** Reescreve a mensagem com a IA do LeadRadar (só a pedido; cada clique é um pedido à IA, como no original). */
export async function rewriteWithAi(user: User, id: number, text: string, ai: boolean) {
  const l = await loadLead(user, id);
  if (l.etapa !== "encontrada" && l.etapa !== "escrita") throw new FunnelError(409, "A mensagem já foi enviada.");
  if (l.excluida || l.invalido) throw new FunnelError(409, "Lead excluído ou com número inválido.");
  await set(id, { mensagem: text.trim().slice(0, 1000), mensagem_origem: ai ? "ia" : "template", etapa: "escrita", falha_escrita: null });
  return publicLead((await getLeadJoin(id))!, await getFunnelSettings());
}

export { db };
