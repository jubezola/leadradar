export const STAGES = [
  { id: "contactado", label: "Contactado" },
  { id: "respondeu", label: "Respondeu" },
  { id: "reuniao", label: "Reunião" },
  { id: "proposta", label: "Proposta" },
  { id: "ganho", label: "Ganho" },
  { id: "perdido", label: "Perdido" },
] as const;

export type Stage = (typeof STAGES)[number]["id"];
export const STAGE_IDS = STAGES.map((s) => s.id) as Stage[];
export const stageLabel = (id: string) => STAGES.find((s) => s.id === id)?.label ?? id;

export type DiagStatus = "none" | "social" | "weak" | "ok" | "error";

export const DIAG_LABEL: Record<DiagStatus, string> = {
  none: "Sem site",
  social: "Só redes sociais",
  weak: "Site fraco",
  ok: "Site OK",
  error: "Site inacessível",
};

export type ScoreItem = { points: number; label: string };

/** Limite diário de empresas contactadas por WhatsApp por utilizador (evita bloqueio temporário do número). */
export const DAILY_WHATSAPP_LIMIT = 30;
