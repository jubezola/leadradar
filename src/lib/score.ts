import type { DiagStatus, ScoreItem } from "./constants";

export type ScoreInput = {
  status: DiagStatus;
  issues: string[];
  socialPlatform: string | null;
  rating: number | null;
  reviewCount: number;
  phone: string | null;
};

/**
 * Nota de oportunidade (0–100). A lógica: empresas com clientes (boas avaliações, muitas avaliações)
 * mas sem presença web própria são as que mais vendas estão a perder, logo ficam no topo.
 */
export function computeScore(b: ScoreInput): { score: number; breakdown: ScoreItem[] } {
  const items: ScoreItem[] = [];

  // 1) Presença online (até 45)
  switch (b.status) {
    case "none":
      items.push({ points: 45, label: "Não tem website" });
      break;
    case "social":
      items.push({ points: 40, label: `Só tem ${b.socialPlatform ?? "redes sociais"}, sem site próprio` });
      break;
    case "error":
      items.push({ points: 38, label: "O site não abre" });
      break;
    case "weak": {
      const pts = Math.min(30, 10 + b.issues.length * 7);
      items.push({ points: pts, label: `Site fraco (${b.issues.length} problema${b.issues.length === 1 ? "" : "s"})` });
      break;
    }
    case "ok":
      items.push({ points: 0, label: "Já tem um site razoável" });
      break;
  }

  // 2) Qualidade das avaliações (até 25)
  if (b.rating === null || b.reviewCount === 0) {
    items.push({ points: 0, label: "Sem avaliações no Google" });
  } else if (b.rating >= 4.5) {
    items.push({ points: 25, label: `Avaliação excelente (${fmt(b.rating)})` });
  } else if (b.rating >= 4.0) {
    items.push({ points: 18, label: `Boa avaliação (${fmt(b.rating)})` });
  } else if (b.rating >= 3.5) {
    items.push({ points: 8, label: `Avaliação razoável (${fmt(b.rating)})` });
  } else {
    items.push({ points: 0, label: `Avaliação baixa (${fmt(b.rating)})` });
  }

  // 3) Volume de clientes (até 20)
  const n = b.reviewCount;
  const vol = n >= 150 ? 20 : n >= 75 ? 16 : n >= 30 ? 12 : n >= 10 ? 7 : n >= 3 ? 3 : 0;
  if (n > 0) items.push({ points: vol, label: `${n} avaliaç${n === 1 ? "ão" : "ões"}: tem clientes reais` });

  // 4) Facilidade de contacto (até 10)
  if (b.phone) {
    const mobile = isMobile(b.phone);
    items.push({ points: mobile ? 10 : 6, label: mobile ? "Telemóvel/celular disponível (WhatsApp)" : "Telefone disponível" });
  } else {
    items.push({ points: 0, label: "Sem telefone público" });
  }

  const score = Math.max(0, Math.min(100, items.reduce((s, i) => s + i.points, 0)));
  return { score, breakdown: items };
}

const fmt = (r: number) => r.toFixed(1).replace(".", ",");

/** Telemóveis PT começam por 9; celulares BR têm 9 dígitos após o DDD. */
export function isMobile(phone: string) {
  const d = phone.replace(/\D/g, "");
  if (d.startsWith("351")) return d[3] === "9";
  if (d.startsWith("55")) return d.length === 13 && d[4] === "9";
  if (d.length === 9) return d[0] === "9";
  return d.length === 11 && d[2] === "9";
}

export function whatsappNumber(phone: string) {
  let d = phone.replace(/\D/g, "");
  if (d.length === 9 && d[0] === "9") d = `351${d}`;
  else if (d.length === 11) d = `55${d}`;
  return d;
}

export function scoreTone(score: number): "hot" | "warm" | "cold" {
  return score >= 70 ? "hot" : score >= 45 ? "warm" : "cold";
}
