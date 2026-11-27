"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import {
  destroySession,
  hashPassword,
  loginStep1,
  loginStep2,
  requireOwner,
  requireUser,
  revokeSessionsFor,
} from "@/lib/auth";
import { get, run } from "@/lib/db";
import {
  canAccessBusiness,
  canAccessLead,
  canAccessSearch,
  diagnosePending,
  ensureLead,
  getBusiness,
  logInteraction,
  parseIssues,
  rediagnose,
  REVERIFY_BATCH,
  reverifyBusinesses,
  runSearch,
  type ReverifyResult,
} from "@/lib/services";
import { generateMessage, type Channel, type Locale } from "@/lib/ai";
import { findPreviousSearch, staleContactIds } from "@/lib/contacts";
import { getSetting, setSetting, SETTING_KEYS } from "@/lib/settings";
import { STAGE_IDS, stageLabel, type Stage } from "@/lib/constants";
import { getFunnelSettings } from "@/lib/funnel";
import { ANY_NICHE, isAnyNiche } from "@/lib/niche";
import { COUNTRIES, parseCountry, type Country } from "@/lib/country";

export type FormState =
  | {
      error?: string;
      ok?: string;
      email?: string;
      duplicate?: { id: number; count: number; date: string; by: string; niche: string; city: string; country: Country };
    }
  | undefined;

// ---------------- autenticação ----------------

export async function loginAction(_: FormState, form: FormData): Promise<FormState> {
  const email = String(form.get("email") ?? "");
  const res = await loginStep1(email, String(form.get("password") ?? ""));
  if (!res.ok) return { error: res.error, email };
  redirect(res.next === "owner-step2" ? "/login/verificar" : "/app");
}

export async function ownerStep2Action(_: FormState, form: FormData): Promise<FormState> {
  const res = await loginStep2(String(form.get("password") ?? ""));
  if (!res.ok) return { error: res.error };
  redirect("/app");
}

export async function logoutAction() {
  await destroySession();
  redirect("/login");
}

// ---------------- pesquisa ----------------

export async function searchAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const nicheRaw = String(form.get("niche") ?? "").trim();
  const niche = isAnyNiche(nicheRaw) ? ANY_NICHE : nicheRaw;
  const city = String(form.get("city") ?? "").trim();
  const country = parseCountry(form.get("country"));
  if (niche.length < 2 || city.length < 2) return { error: "Indique o nicho e a cidade." };
  if (niche.length > 80 || city.length > 80) return { error: "Nicho ou cidade demasiado longos." };

  if (form.get("force") !== "1" && (await getSetting(SETTING_KEYS.googlePlaces))) {
    const prev = await findPreviousSearch(user, niche, city, country);
    if (prev) {
      return {
        duplicate: { id: prev.id, count: Number(prev.result_count), date: prev.created_at, by: prev.user_name, niche, city, country },
      };
    }
  }

  const depthRaw = String(form.get("depth") ?? "maxima");
  const depth: "normal" | "alargada" | "maxima" = depthRaw === "normal" || depthRaw === "alargada" ? depthRaw : "maxima";

  let searchId: number;
  try {
    ({ searchId } = await runSearch(user, niche, city, depth, country));
  } catch (e) {
    console.error("[LeadRadar] search:", e);
    return { error: `A pesquisa em ${COUNTRIES[country].name} falhou: ${e instanceof Error ? e.message : "erro desconhecido"}` };
  }
  revalidatePath("/app");
  redirect(`/app/pesquisa/${searchId}`);
}

/** Analisa o próximo lote de sites pendentes de uma pesquisa. Devolve quantos faltam. */
export async function diagnosePendingAction(searchId: number) {
  const user = await requireUser();
  if (!(await canAccessSearch(user, searchId))) return { remaining: 0 };
  return { remaining: await diagnosePending(searchId) };
}

export async function rediagnoseAction(businessId: number) {
  const user = await requireUser();
  if (!(await canAccessBusiness(user, businessId))) return;
  await rediagnose(businessId);
  revalidatePath(`/app/empresa/${businessId}`);
}

export type ReverifyState = { ok: string } | { error: string };
const summarize = (r: ReverifyResult): ReverifyState => {
  if (!r.checked) return { error: r.error ?? "Nada para verificar." };
  if (r.failed === r.checked) return { error: `A Google não respondeu: ${r.error ?? "erro desconhecido"}` };
  const parts = [`${r.checked} verificados`, `${r.updated} com dados novos`, `${r.closed} fechados/removidos`];
  if (r.failed) parts.push(`${r.failed} falharam`);
  return { ok: parts.join(" · ") };
};
/** Re-verifica um contacto na Google (telefone, site, avaliação, se ainda existe). */
export async function reverifyAction(businessId: number): Promise<ReverifyState> {
  const user = await requireUser();
  if (!(await canAccessBusiness(user, businessId))) return { error: "Sem acesso a esta empresa." };
  const r = await reverifyBusinesses([businessId]);
  revalidatePath(`/app/empresa/${businessId}`);
  revalidatePath("/app/contatos");
  return summarize(r);
}
/** Re-verifica o próximo lote de contactos desatualizados (mais de 30 dias). */
export async function reverifyStaleAction(): Promise<ReverifyState> {
  const user = await requireUser();
  const ids = await staleContactIds(user, REVERIFY_BATCH);
  if (!ids.length) return { ok: "Todos os contactos estão atualizados." };
  const r = await reverifyBusinesses(ids);
  revalidatePath("/app/contatos");
  return summarize(r);
}
// ---------------- mensagens ----------------

export async function generateMessageAction(input: { businessId: number; channel: Channel; locale: Locale }) {
  const user = await requireUser();
  if (!(await canAccessBusiness(user, input.businessId))) return { error: "Sem acesso a esta empresa." };
  const b = await getBusiness(input.businessId);
  if (!b) return { error: "Empresa não encontrada." };

  const apiKey = await getSetting(SETTING_KEYS.anthropic);
  const msg = await generateMessage(
    apiKey,
    {
      name: b.name,
      niche: b.niche,
      city: b.city,
      category: b.category,
      rating: b.rating,
      reviewCount: Number(b.review_count),
      website: b.website,
      status: b.status ?? "none",
      socialPlatform: b.social_platform,
      issues: parseIssues(b.issues),
      senderName: user.name,
    },
    input.channel,
    input.locale,
  );
  await run(
    `INSERT INTO messages (business_id, user_id, channel, locale, subject, content, ai) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [b.id, user.id, input.channel, input.locale, msg.subject, msg.content, msg.ai ? 1 : 0],
  );
  return { subject: msg.subject, content: msg.content, ai: msg.ai, warning: msg.warning };
}

/** Chamado quando o utilizador envia/copia a mensagem: cria o lead (se não existir) e regista o contacto. */
export async function markContactedAction(input: { businessId: number; channel: Channel; content: string }) {
  const user = await requireUser();
  if (!(await canAccessBusiness(user, input.businessId))) return { error: "Sem acesso." };
  const existing = await get<{ assigned_to: number | null }>(`SELECT assigned_to FROM leads WHERE business_id = ?`, [input.businessId]);
  if (existing && user.role !== "owner" && existing.assigned_to !== user.id) {
    return { error: "Esta empresa já está a ser trabalhada por outro membro da equipa." };
  }
  let sentToday = 0;
  const DAILY_WHATSAPP_LIMIT = (await getFunnelSettings()).limite_diario;
  if (input.channel === "whatsapp") {
    const rows = await get<{ n: number; same: number }>(
      `SELECT COUNT(DISTINCT i.lead_id) AS n,
              COUNT(DISTINCT CASE WHEN l.business_id = ? THEN i.lead_id END) AS same
         FROM interactions i JOIN leads l ON l.id = i.lead_id
        WHERE i.user_id = ? AND i.type = 'message'
          AND i.content LIKE 'Mensagem enviada por WhatsApp%'
          AND date(i.created_at) = date('now')`,
      [input.businessId, user.id],
    );
    sentToday = rows?.n ?? 0;
    if (!rows?.same && sentToday >= DAILY_WHATSAPP_LIMIT) {
      return {
        error: `Limite diário de ${DAILY_WHATSAPP_LIMIT} contactos por WhatsApp atingido. Continua amanhã para evitar que o WhatsApp bloqueie o teu número.`,
      };
    }
    if (!rows?.same) sentToday += 1;
  }
  const leadId = await ensureLead(user, input.businessId);
  await logInteraction(leadId, user.id, "message", `Mensagem enviada por ${input.channel === "whatsapp" ? "WhatsApp" : "email"}:\n${input.content.slice(0, 2000)}`);
  revalidatePath(`/app/empresa/${input.businessId}`);
  revalidatePath("/app/funil");
  revalidatePath("/app", "layout");
  return { ok: true, leadId, sentToday, limit: DAILY_WHATSAPP_LIMIT };
}

export async function addToPipelineAction(businessId: number) {
  const user = await requireUser();
  if (!(await canAccessBusiness(user, businessId))) return;
  const existing = await get(`SELECT 1 FROM leads WHERE business_id = ?`, [businessId]);
  if (!existing) await ensureLead(user, businessId);
  revalidatePath(`/app/empresa/${businessId}`);
  revalidatePath("/app/funil");
}

// ---------------- CRM ----------------

export async function moveLeadAction(leadId: number, stage: Stage) {
  const user = await requireUser();
  if (!STAGE_IDS.includes(stage)) return { error: "Fase inválida." };
  if (!(await canAccessLead(user, leadId))) return { error: "Sem acesso." };
  const lead = await get<{ stage: string; business_id: number }>(`SELECT stage, business_id FROM leads WHERE id = ?`, [leadId]);
  if (!lead || lead.stage === stage) return { ok: true };
  await run(`UPDATE leads SET stage = ?, updated_at = datetime('now') WHERE id = ?`, [stage, leadId]);
  await logInteraction(leadId, user.id, "stage", `${stageLabel(lead.stage)} → ${stageLabel(stage)}`);
  revalidatePath("/app/funil");
  revalidatePath(`/app/empresa/${lead.business_id}`);
  return { ok: true };
}

export async function updateLeadAction(_: FormState, form: FormData): Promise<FormState> {
  const user = await requireUser();
  const leadId = Number(form.get("leadId"));
  if (!(await canAccessLead(user, leadId))) return { error: "Sem acesso." };
  const lead = await get<{ business_id: number; assigned_to: number | null }>(`SELECT business_id, assigned_to FROM leads WHERE id = ?`, [leadId]);
  if (!lead) return { error: "Lead não encontrado." };

  const followup = String(form.get("next_followup") ?? "").trim() || null;
  const valueRaw = String(form.get("deal_value") ?? "").replace(",", ".").trim();
  const value = valueRaw ? Number(valueRaw) : null;
  if (value !== null && (!Number.isFinite(value) || value < 0)) return { error: "Valor inválido." };
  if (followup && !/^\d{4}-\d{2}-\d{2}$/.test(followup)) return { error: "Data inválida." };

  await run(`UPDATE leads SET next_followup = ?, deal_value = ?, updated_at = datetime('now') WHERE id = ?`, [followup, value, leadId]);

  if (user.role === "owner" && form.has("assigned_to")) {
    const to = Number(form.get("assigned_to")) || null;
    if (to !== lead.assigned_to) {
      const target = to ? await get<{ name: string }>(`SELECT name FROM users WHERE id = ? AND active = 1 AND kind = 'team'`, [to]) : null;
      if (to && !target) return { error: "Funcionário inválido." };
      await run(`UPDATE leads SET assigned_to = ? WHERE id = ?`, [to, leadId]);
      await logInteraction(leadId, user.id, "assign", to ? `Atribuído a ${target!.name}` : "Sem responsável");
    }
  }

  const note = String(form.get("note") ?? "").trim();
  if (note) await logInteraction(leadId, user.id, "note", note.slice(0, 4000));

  revalidatePath(`/app/empresa/${lead.business_id}`);
  revalidatePath("/app/funil");
  return { ok: "Guardado." };
}

// ---------------- equipa (só dono) ----------------

export async function createEmployeeAction(_: FormState, form: FormData): Promise<FormState> {
  await requireOwner();
  const name = String(form.get("name") ?? "").trim();
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const password = String(form.get("password") ?? "");
  if (!name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { error: "Nome e e-mail válidos são obrigatórios." };
  if (password.length < 8) return { error: "A senha tem de ter pelo menos 8 caracteres." };
  if (email === process.env.OWNER_EMAIL?.trim().toLowerCase()) return { error: "Esse e-mail é o do dono." };
  if (await get(`SELECT 1 FROM users WHERE email = ?`, [email])) return { error: "Já existe uma conta com esse e-mail." };

  await run(`INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, 'employee')`, [name, email, await hashPassword(password)]);
  revalidatePath("/app/equipa");
  return { ok: `Conta de ${name} criada.` };
}

export async function updateEmployeeAction(_: FormState, form: FormData): Promise<FormState> {
  await requireOwner();
  const id = Number(form.get("id"));
  const target = await get<{ role: string; kind: string }>(`SELECT role, kind FROM users WHERE id = ?`, [id]);
  if (!target || target.role !== "employee" || target.kind !== "team") return { error: "Funcionário não encontrado." };

  const name = String(form.get("name") ?? "").trim();
  if (name) await run(`UPDATE users SET name = ? WHERE id = ?`, [name, id]);

  const password = String(form.get("password") ?? "");
  if (password) {
    if (password.length < 8) return { error: "A nova senha tem de ter pelo menos 8 caracteres." };
    await run(`UPDATE users SET password_hash = ? WHERE id = ?`, [await hashPassword(password), id]);
    await revokeSessionsFor(id);
  }
  revalidatePath("/app/equipa");
  return { ok: "Alterações guardadas." };
}

export async function toggleEmployeeAction(id: number) {
  await requireOwner();
  const target = await get<{ role: string; active: number }>(`SELECT role, active FROM users WHERE id = ?`, [id]);
  if (!target || target.role !== "employee") return;
  const active = target.active ? 0 : 1;
  await run(`UPDATE users SET active = ? WHERE id = ?`, [active, id]);
  if (!active) await revokeSessionsFor(id); // perde o acesso de imediato
  revalidatePath("/app/equipa");
}

// ---------------- configurações (só dono) ----------------

export async function saveSettingsAction(_: FormState, form: FormData): Promise<FormState> {
  await requireOwner();
  for (const key of [SETTING_KEYS.googlePlaces, SETTING_KEYS.pagespeed, SETTING_KEYS.anthropic]) {
    const v = form.get(key);
    if (typeof v === "string" && v.trim()) await setSetting(key, v.trim());
    if (form.get(`clear_${key}`) === "on") await setSetting(key, null);
  }
  const locale = String(form.get(SETTING_KEYS.defaultLocale) ?? "");
  if (locale === "pt-PT" || locale === "pt-BR") await setSetting(SETTING_KEYS.defaultLocale, locale);
  revalidatePath("/app", "layout");
  return { ok: "Configurações guardadas." };
}
