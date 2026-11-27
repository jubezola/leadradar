"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { all, get, isTemporaryDb, run } from "@/lib/db";
import {
  cancelCampaign, FunnelError, funnelStats, getFunnelSettings, leadAction, listCampaigns, listFunnelLeads, loadLead,
  rewriteWithAi, saveFunnelSettings, searchStep, startCampaign, writeStep, type Action, type LeadQuery, type Scope,
} from "@/lib/funnel";
import { generateMessage } from "@/lib/ai";
import { getBusiness, parseIssues } from "@/lib/services";
import { getSetting, SETTING_KEYS } from "@/lib/settings";

type Res<T> = { ok: true; data: T } | { ok: false; error: string; status: number };

async function wrap<T>(fn: () => Promise<T>): Promise<Res<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (e) {
    if (e instanceof FunnelError) return { ok: false, error: e.message, status: e.status };
    // redirect() do Next (sessão expirada) tem de continuar a propagar-se.
    if (e && typeof e === "object" && "digest" in e && String((e as { digest: unknown }).digest).startsWith("NEXT_REDIRECT")) throw e;
    console.error("[Funil]", e);
    return { ok: false, error: "Erro inesperado. Tenta de novo.", status: 500 };
  }
}

const str = (v: unknown, max = 100) => (typeof v === "string" ? v.slice(0, max) : "");
const scopeOf = (q: Record<string, unknown>): Scope => ({ campanha: str(q.campanha, 20) || undefined, pessoa: str(q.pessoa, 12) || undefined });

export async function funnelBootstrap() {
  return wrap(async () => {
    const user = await requireUser();
    const team = user.role === "owner"
      ? await all<{ id: number; name: string }>(`SELECT id, name FROM users WHERE active = 1 AND kind = 'team' ORDER BY role DESC, name`)
      : [];
    return {
      user: { id: user.id, name: user.name, role: user.role },
      team: team.map((t) => ({ id: Number(t.id), name: t.name })),
      settings: await getFunnelSettings(),
      temporario: isTemporaryDb(),
      googleKey: !!(await getSetting(SETTING_KEYS.googlePlaces)),
      aiKey: !!(await getSetting(SETTING_KEYS.anthropic)),
    };
  });
}

export async function funnelState(q: Record<string, unknown>) {
  return wrap(async () => {
    const user = await requireUser();
    const [stats, campanhas] = await Promise.all([funnelStats(user, scopeOf(q)), listCampaigns(user)]);
    return { ...stats, campanhas };
  });
}

export async function funnelLeads(q: Record<string, unknown>) {
  return wrap(async () => {
    const user = await requireUser();
    const lq: LeadQuery = { ...scopeOf(q) };
    for (const k of ["etapa", "so_etapa", "tipo", "resultado", "nome", "followup", "falha", "fila", "pagina", "limite"] as const) {
      const v = str(q[k], 80);
      if (v) lq[k] = v;
    }
    return listFunnelLeads(user, lq);
  });
}

export async function funnelStart(input: Record<string, unknown>) {
  return wrap(async () => {
    const user = await requireUser();
    const r = await startCampaign(user, {
      niche: str(input.niche), city: str(input.city), country: str(input.country, 4), depth: str(input.depth, 12), requestKey: str(input.requestKey, 64),
    });
    return { id: Number(r.campanha.id), existente: r.existente };
  });
}

/** Um passo: avança a pesquisa (se houver campanha a correr) e escreve o próximo lote de mensagens. */
export async function funnelTick(campaignId: number | null) {
  return wrap(async () => {
    const user = await requireUser();
    if (campaignId != null && Number.isInteger(campaignId)) await searchStep(user, campaignId);
    const escritas = await writeStep(user);
    return { escritas };
  });
}

export async function funnelCancel(campaignId: number) {
  return wrap(async () => {
    const user = await requireUser();
    await cancelCampaign(user, Number(campaignId));
    return true;
  });
}

const ACTIONS: Action[] = ["edit", "send", "respond", "followup", "exclude", "invalid", "undo", "assign", "regenerate", "retry"];

export async function funnelLeadAction(id: number, action: string, body: Record<string, unknown> = {}) {
  return wrap(async () => {
    const user = await requireUser();
    if (!Number.isInteger(id) || !ACTIONS.includes(action as Action)) throw new FunnelError(400, "Pedido inválido.");
    const clean: Record<string, unknown> = {};
    if (body.mensagem != null) clean.mensagem = str(body.mensagem, 2000);
    if (body.resultado != null) clean.resultado = str(body.resultado, 20);
    if (body.nota != null) clean.nota = str(body.nota, 500);
    if (body.canal != null) clean.canal = str(body.canal, 10);
    if (body.what != null) clean.what = str(body.what, 12);
    if (body.user_id != null) clean.user_id = Number(body.user_id);
    const lead = await leadAction(user, id, action as Action, clean);
    if (action === "send" || action === "respond" || action === "assign" || action === "undo") {
      revalidatePath("/app/funil");
      revalidatePath("/app", "layout");
    }
    return lead;
  });
}

/** Reescreve a mensagem com a IA do LeadRadar (só a pedido). Sem chave → modelo padrão do original. */
export async function funnelAiRewrite(id: number) {
  return wrap(async () => {
    const user = await requireUser();
    const l = await loadLead(user, Number(id));
    const recent = await get<{ n: number }>(`SELECT COUNT(*) AS n FROM messages WHERE user_id = ? AND created_at > datetime('now', '-1 minute')`, [user.id]);
    if (Number(recent?.n) >= 20) throw new FunnelError(429, "Demasiadas mensagens seguidas. Espera um minuto.");
    const b = await getBusiness(l.business_id);
    if (!b) throw new FunnelError(404, "Empresa não encontrada.");
    const msg = await generateMessage(
      await getSetting(SETTING_KEYS.anthropic),
      {
        name: b.name, niche: b.niche, city: b.city, category: b.category, rating: b.rating, reviewCount: Number(b.review_count),
        website: b.website, status: b.status ?? (l.site_tipo === "so_redes" ? "social" : "none"), socialPlatform: b.social_platform,
        issues: parseIssues(b.issues), senderName: user.name,
      },
      "whatsapp",
      l.pais === "BR" ? "pt-BR" : "pt-PT",
    );
    await run(`INSERT INTO messages (business_id, user_id, channel, locale, subject, content, ai) VALUES (?, ?, 'whatsapp', ?, NULL, ?, ?)`,
      [b.id, user.id, l.pais === "BR" ? "pt-BR" : "pt-PT", msg.content, msg.ai ? 1 : 0]);
    const lead = await rewriteWithAi(user, l.id, msg.content, msg.ai);
    return { lead, warning: msg.warning ?? (msg.ai ? null : "Sem chave da IA: foi usado o modelo padrão do LeadRadar.") };
  });
}

export async function funnelSaveSettings(input: Record<string, unknown>) {
  return wrap(async () => {
    const user = await requireUser();
    if (user.role !== "owner") throw new FunnelError(403, "Só o dono altera as definições.");
    const patch: Record<string, unknown> = {};
    if (input.limite_diario != null) patch.limite_diario = Number(input.limite_diario);
    if (input.dias_followup != null) patch.dias_followup = Number(input.dias_followup);
    if (input.assinatura != null) patch.assinatura = str(input.assinatura, 80);
    const s = await saveFunnelSettings(patch);
    revalidatePath("/app", "layout");
    return s;
  });
}
