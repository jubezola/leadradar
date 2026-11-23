import "server-only";
import type { DiagStatus } from "./constants";

export type DiagnosisResult = {
  status: DiagStatus;
  https: boolean | null;
  loadMs: number | null;
  mobileFriendly: boolean | null;
  pagespeedScore: number | null;
  socialPlatform: string | null;
  issues: string[];
};

const SOCIAL: Array<[RegExp, string]> = [
  [/(^|\.)instagram\.com$/i, "Instagram"],
  [/(^|\.)facebook\.com$/i, "Facebook"],
  [/(^|\.)fb\.com$/i, "Facebook"],
  [/(^|\.)fb\.me$/i, "Facebook"],
  [/(^|\.)linktr\.ee$/i, "Linktree"],
  [/(^|\.)tiktok\.com$/i, "TikTok"],
  [/(^|\.)wa\.me$/i, "WhatsApp"],
  [/(^|\.)whatsapp\.com$/i, "WhatsApp"],
];

const SLOW_MS = 3000;

export function socialPlatformOf(url: string): string | null {
  try {
    const host = new URL(url).hostname;
    return SOCIAL.find(([re]) => re.test(host))?.[1] ?? null;
  } catch {
    return null;
  }
}

async function pagespeed(url: string, key: string): Promise<number | null> {
  try {
    const api = new URL("https://www.googleapis.com/pagespeedonline/v5/runPagespeed");
    api.searchParams.set("url", url);
    api.searchParams.set("strategy", "mobile");
    api.searchParams.set("category", "performance");
    api.searchParams.set("key", key);
    const res = await fetch(api, { signal: AbortSignal.timeout(45_000), cache: "no-store" });
    if (!res.ok) return null;
    const data = (await res.json()) as { lighthouseResult?: { categories?: { performance?: { score?: number } } } };
    const s = data.lighthouseResult?.categories?.performance?.score;
    return typeof s === "number" ? Math.round(s * 100) : null;
  } catch {
    return null;
  }
}

/** Verifica se o site existe, se é seguro (HTTPS), rápido e adaptado a celular. */
export async function diagnoseWebsite(website: string | null, pagespeedKey?: string, timeoutMs = 15_000): Promise<DiagnosisResult> {
  const base: DiagnosisResult = {
    status: "none",
    https: null,
    loadMs: null,
    mobileFriendly: null,
    pagespeedScore: null,
    socialPlatform: null,
    issues: [],
  };
  if (!website) return base;

  let url = website.trim();
  if (!/^https?:\/\//i.test(url)) url = `http://${url}`;

  const social = socialPlatformOf(url);
  if (social) {
    return { ...base, status: "social", socialPlatform: social, issues: [`Só tem ${social} como presença online`] };
  }

  const started = Date.now();
  let res: Response;
  let html = "";
  try {
    res = await fetch(url, {
      redirect: "follow",
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        "User-Agent": "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Mobile Safari/537.36 LeadRadar",
        Accept: "text/html,application/xhtml+xml",
      },
      cache: "no-store",
    });
    html = (await res.text()).slice(0, 400_000);
  } catch {
    return { ...base, status: "error", issues: ["O site não abre (fora do ar ou demasiado lento)"] };
  }
  const loadMs = Date.now() - started;
  const finalUrl = res.url || url;

  // Redirecionou para uma rede social? Conta como "só redes sociais".
  const finalSocial = socialPlatformOf(finalUrl);
  if (finalSocial) {
    return { ...base, status: "social", socialPlatform: finalSocial, issues: [`O domínio só redireciona para ${finalSocial}`] };
  }

  // 401/403/429: o site existe mas bloqueia robôs (Cloudflare, etc.). Não é uma falha do site,
  // por isso não conta como oportunidade: fica como "OK" (não foi possível analisar em detalhe).
  if ([401, 403, 429].includes(res.status)) {
    return { ...base, status: "ok", https: finalUrl.toLowerCase().startsWith("https://"), loadMs };
  }
  if (res.status >= 400) {
    return { ...base, status: "error", loadMs, issues: [`O site devolve erro ${res.status}`] };
  }

  const https = finalUrl.toLowerCase().startsWith("https://");
  const mobileFriendly = /<meta[^>]+name=["']?viewport["']?[^>]*>/i.test(html);
  const psi = pagespeedKey ? await pagespeed(finalUrl, pagespeedKey) : null;

  const issues: string[] = [];
  if (!https) issues.push('Sem HTTPS: o navegador mostra o aviso "Não seguro"');
  if (psi !== null ? psi < 50 : loadMs > SLOW_MS) {
    issues.push(
      psi !== null
        ? `Lento no celular: PageSpeed ${psi}/100`
        : `Lento: demora ${(loadMs / 1000).toFixed(1)} s a responder`,
    );
  }
  if (!mobileFriendly) issues.push("Não está adaptado a celular (sem meta viewport)");
  if (html.length < 1500) issues.push("Página quase vazia ou em construção");

  return {
    status: issues.length ? "weak" : "ok",
    https,
    loadMs,
    mobileFriendly,
    pagespeedScore: psi,
    socialPlatform: null,
    issues,
  };
}
