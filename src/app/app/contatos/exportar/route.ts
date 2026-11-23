import { getCurrentUser } from "@/lib/auth";
import { listContacts, parseContactFilters } from "@/lib/contacts";
import { DIAG_LABEL, stageLabel, type DiagStatus } from "@/lib/constants";
import { parseIssues } from "@/lib/services";

export const dynamic = "force-dynamic";

const cell = (v: unknown) => {
  const s = v === null || v === undefined ? "" : String(v);
  // Evita injeção de fórmulas no Excel e escapa aspas.
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
};

/** Exporta os contatos (com os filtros atuais) para CSV, pronto a abrir no Excel. */
export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return new Response("Não autenticado", { status: 401 });
  // Só o dono exporta: assinantes e funcionários nunca descarregam a base (evita "pagar, baixar tudo e cancelar").
  if (user.role !== "owner") {
    return new Response("Exportação indisponível.", { status: 403 });
  }

  const sp = Object.fromEntries(new URL(req.url).searchParams.entries());
  const rows = await listContacts(user, { ...parseContactFilters(sp), page: 1, pageSize: 20_000 });

  const header = [
    "Nome", "Nicho", "Cidade", "Morada", "Telefone", "Website", "Avaliação", "Nº avaliações",
    "Diagnóstico", "Problemas", "Pontuação", "Fase no funil", "Responsável", "Google Maps",
  ];
  const lines = rows.map((b) =>
    [
      b.name, b.niche, b.city, b.address, b.phone, b.website,
      b.rating === null ? "" : String(b.rating).replace(".", ","), b.review_count,
      b.status ? DIAG_LABEL[b.status as DiagStatus] : "", parseIssues(b.issues).join("; "),
      b.score, b.lead_stage ? stageLabel(b.lead_stage) : "", b.lead_assignee_name, b.maps_url,
    ].map(cell).join(";"),
  );
  // BOM + ";" para o Excel em português abrir com acentos e colunas certas.
  const csv = "﻿" + [header.map(cell).join(";"), ...lines].join("\r\n");
  const date = new Date().toISOString().slice(0, 10);
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="leadradar-contatos-${date}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
