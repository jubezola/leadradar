// Mensagens do funil por templates (custo zero): geradas uma vez e guardadas.
// A IA (Claude) só é usada quando a pessoa carrega em "Reescrever com IA", como no LeadRadar original.
export type MsgLead = {
  key: string; // identificador estável (place_id) para variar o texto de forma determinística
  nome: string;
  cidade: string | null;
  nicho: string | null;
  categoria: string | null;
  avaliacao: number | null;
  n_avaliacoes: number;
  site_tipo: "nenhum" | "so_redes";
  rede_social: string | null;
  pais: "PT" | "BR";
};
export type MsgCtx = { remetente: string; assinatura: string };

const T = {
  PT: {
    open: ["Olá, equipa da {nome}!", "Olá, pessoal da {nome}!", "Bom dia, equipa da {nome}!", "Olá, {nome}!"],
    rating: "Vi que têm {avaliacao}★ com {n} avaliações no Google, mas não encontrei um site vosso.",
    social: ["Vi que estão no {rede}, mas não encontrei um site vosso.", "Encontrei o vosso {rede}, mas não vi um site próprio."],
    none: ["Encontrei a {nome} no Google Maps{em}, mas não encontrei um site vosso.", "Vi a {nome} no Google Maps{em} e reparei que ainda não têm site."],
    valueRated: ["Faço sites para negócios locais que transformam essas avaliações em pedidos de orçamento.", "Crio sites que transformam essas avaliações em pedidos de orçamento."],
    value: ["Faço sites para negócios locais que aparecem no Google e trazem pedidos de orçamento.", "Crio sites para negócios locais pensados para trazer pedidos de orçamento do Google."],
    cta: ["Posso enviar-vos um exemplo rápido, sem compromisso?", "Querem que vos mostre um exemplo, sem compromisso?", "Posso mandar-vos uma ideia de como ficaria?"],
    follow: ["Olá de novo, equipa da {nome}! Sei que os dias são corridos. Ainda faz sentido enviar-vos o exemplo do site?", "Olá, {nome}! Só para não deixar a conversa a meio: posso enviar-vos o exemplo de que falei?"],
    script: ["Apresentação: \"Bom dia, fala {remetente}. Falo com o responsável da {nome}?\"", "Motivo: {detalhe}", "Pergunta: \"{cta}\""],
  },
  BR: {
    open: ["Oi, pessoal da {nome}!", "Oi, equipe da {nome}!", "Olá, pessoal da {nome}!", "Oi, {nome}!"],
    rating: "Vi que vocês têm {avaliacao}★ com {n} avaliações no Google, mas não achei um site de vocês.",
    social: ["Vi que vocês estão no {rede}, mas não achei um site de vocês.", "Achei o {rede} de vocês, mas não vi um site próprio."],
    none: ["Achei a {nome} no Google Maps{em}, mas não encontrei um site de vocês.", "Vi a {nome} no Google Maps{em} e reparei que vocês ainda não têm site."],
    valueRated: ["Eu crio sites para negócios locais que transformam essas avaliações em pedidos de orçamento.", "Faço sites que transformam essas avaliações em pedidos de orçamento."],
    value: ["Eu crio sites para negócios locais que aparecem no Google e trazem pedidos de orçamento.", "Faço sites para negócios locais pensados para trazer pedidos de orçamento do Google."],
    cta: ["Posso mandar um exemplo rápido, sem compromisso?", "Querem que eu mostre um exemplo, sem compromisso?", "Posso mandar uma ideia de como ficaria?"],
    follow: ["Oi de novo, pessoal da {nome}! Sei que a correria é grande. Ainda faz sentido eu mandar o exemplo do site?", "Oi, {nome}! Só para não deixar a conversa pela metade: posso mandar o exemplo que comentei?"],
    script: ["Apresentação: \"Bom dia, aqui é {remetente}. Falo com o responsável da {nome}?\"", "Motivo: {detalhe}", "Pergunta: \"{cta}\""],
  },
} as const;

function hash(s: string) { let h = 2166136261; for (const c of s) { h ^= c.codePointAt(0)!; h = Math.imul(h, 16777619); } return h >>> 0; }
const pick = <X,>(arr: readonly X[], seed: string, salt: string) => arr[hash(seed + ":" + salt) % arr.length];
const fill = (s: string, v: Record<string, string>) => s.replace(/\{(\w+)\}/g, (m, k) => v[k] ?? m);

function vars(l: MsgLead, ctx: MsgCtx) {
  return {
    nome: l.nome, em: l.cidade ? ` em ${l.cidade}` : "", rede: l.rede_social || "Instagram", remetente: ctx.remetente.split(" ")[0] || ctx.remetente,
    avaliacao: l.avaliacao != null ? l.avaliacao.toFixed(1).replace(".", ",") : "", n: String(l.n_avaliacoes ?? ""),
  };
}
/** Só usa a avaliação como detalhe quando é boa e tem avaliações suficientes (≥ 4,0 com ≥ 5). */
const rated = (l: MsgLead) => l.avaliacao != null && l.avaliacao >= 4 && l.n_avaliacoes >= 5;
function detail(l: MsgLead, seed: string) {
  const t = T[l.pais], v = vars(l, { remetente: "", assinatura: "" });
  if (rated(l)) return fill(t.rating, v);
  if (l.site_tipo === "so_redes") return fill(pick(t.social, seed, "s"), v);
  return fill(pick(t.none, seed, "d"), v);
}
const signature = (l: MsgLead, ctx: MsgCtx) => fill(ctx.assinatura || "{remetente}, y.e.s", vars(l, ctx)).trim();

/** 4 linhas: abertura, um detalhe concreto, valor, um único CTA em pergunta + assinatura. Sem links. */
export function firstMessage(l: MsgLead, ctx: MsgCtx, variant = 0) {
  const t = T[l.pais], v = vars(l, ctx), seed = `${l.key}#${variant}`;
  return [fill(pick(t.open, seed, "o"), v), detail(l, seed), pick(rated(l) ? t.valueRated : t.value, seed, "v"), `${pick(t.cta, seed, "c")} — ${signature(l, ctx)}`].join("\n");
}

export function followUpMessage(l: MsgLead, ctx: MsgCtx) {
  return `${fill(pick(T[l.pais].follow, l.key, "f"), vars(l, ctx))} — ${signature(l, ctx)}`;
}

/** Guião de chamada de 3 linhas derivado da mensagem guardada. */
export function callScript(l: MsgLead, ctx: MsgCtx, mensagem: string | null) {
  const lines = String(mensagem || "").split("\n");
  const det = lines.length >= 3 ? lines[1] : detail(l, l.key);
  const last = (lines[lines.length - 1] || "").split(" — ")[0];
  const cta = /\?$/.test(last) ? last : pick(T[l.pais].cta, l.key, "c");
  return T[l.pais].script.map((s) => fill(s, { ...vars(l, ctx), detalhe: det, cta }));
}
