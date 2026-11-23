import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { DIAG_LABEL, type DiagStatus } from "./constants";

export type MessageContext = {
  name: string;
  niche: string | null;
  city: string | null;
  category: string | null;
  rating: number | null;
  reviewCount: number;
  website: string | null;
  status: DiagStatus;
  socialPlatform: string | null;
  issues: string[];
  senderName: string;
};

export type Channel = "whatsapp" | "email";
export type Locale = "pt-PT" | "pt-BR";
export type GeneratedMessage = { subject: string | null; content: string; ai: boolean };

const SYSTEM = `És um especialista em prospecção comercial para freelancers e agências que criam websites.
Escreves primeiras mensagens de abordagem curtas, humanas e específicas para pequenas empresas locais.

Regras:
- Usa pelo menos UM dado real e concreto da empresa que te é dado (ex.: só divulga no Instagram, avaliação 4,8 com 120 avaliações, site sem HTTPS, site lento no celular). Nunca inventes factos que não estejam no contexto.
- Explica a consequência prática em linguagem de cliente final (ex.: "quem pesquisa 'esteticista em Lisboa' no Google não vos encontra e acaba por marcar noutro sítio").
- Tom: simpático, direto, sem jargão técnico, sem exageros nem promessas de resultados, sem emojis em excesso (no máximo 1 no WhatsApp, nenhum no email).
- Diz que já fizeste o site (uma proposta pronta para esta empresa, sem compromisso) e termina com uma pergunta simples e de baixo compromisso: se a pessoa quer ver o site através de um vídeo curto que vais enviar por WhatsApp (ex.: "Já fiz uma proposta de site para vocês. Querem ver num vídeo curto que vos envio por aqui?"). Não inventes link nem preço.
- WhatsApp: no máximo 40 palavras, em 3 frases curtas: (1) saudação + "Daqui fala o <primeiro nome do remetente>.", (2) o dado real e a consequência numa só frase, (3) "já fiz o site" + pergunta do vídeo. Vai direto ao ponto: sem explicar o que fazes, sem outras apresentações além do "Daqui fala o ...", sem repetir ideias.
- Email: no máximo 110 palavras no corpo. A primeira linha da resposta tem de ser "Assunto: <assunto curto e específico>", seguida de uma linha em branco e do corpo.
- OBRIGATÓRIO em todas as mensagens (WhatsApp e email): logo a seguir à saudação, escreve exatamente "Daqui fala o <primeiro nome do remetente>." (ex.: "Olá! Daqui fala o João."). Nunca omitas esta frase.
- No email, assina também no fim apenas com o primeiro nome do remetente.
- Responde só com a mensagem, sem comentários nem aspas à volta.`;

function contextBlock(c: MessageContext, channel: Channel, locale: Locale) {
  const lines = [
    `Canal: ${channel === "whatsapp" ? "WhatsApp" : "Email"}`,
    `Variante de língua: ${locale === "pt-BR" ? "português do Brasil (use 'você', 'celular', 'site')" : "português de Portugal (use 'vocês'/'vós' de forma natural, 'telemóvel', 'site')"}`,
    `Remetente: ${c.senderName}`,
    `Empresa: ${c.name}`,
    c.category ? `Categoria: ${c.category}` : null,
    c.niche ? `Nicho pesquisado: ${c.niche}` : null,
    c.city ? `Cidade: ${c.city}` : null,
    c.rating !== null ? `Avaliação no Google: ${c.rating.toFixed(1)} (${c.reviewCount} avaliações)` : "Sem avaliações no Google",
    `Diagnóstico da presença online: ${DIAG_LABEL[c.status]}`,
    c.socialPlatform ? `Rede social usada: ${c.socialPlatform}` : null,
    c.website ? `URL atual: ${c.website}` : null,
    c.issues.length ? `Problemas detetados: ${c.issues.join("; ")}` : null,
  ];
  return lines.filter(Boolean).join("\n");
}

function parse(text: string, channel: Channel): { subject: string | null; content: string } {
  const t = text.trim();
  if (channel !== "email") return { subject: null, content: t };
  const m = t.match(/^assunto:\s*(.+)\n+([\s\S]*)$/i);
  return m ? { subject: m[1].trim(), content: m[2].trim() } : { subject: null, content: t };
}

export async function generateMessage(
  apiKey: string | undefined,
  c: MessageContext,
  channel: Channel,
  locale: Locale,
): Promise<GeneratedMessage & { warning?: string }> {
  if (!apiKey) return { ...templateMessage(c, channel, locale), ai: false };

  try {
    const client = new Anthropic({ apiKey });
    const response = await client.beta.messages.create({
      model: "claude-opus-5-5",
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low" },
      system: SYSTEM,
      messages: [
        {
          role: "user",
          content: `Escreve a mensagem de primeira abordagem para esta empresa. Inclui obrigatoriamente a frase "Daqui fala o ${c.senderName.split(" ")[0]}." logo após a saudação.\n\n${contextBlock(c, channel, locale)}`,
        },
      ],
    });

    if (response.stop_reason === "refusal") {
      return { ...templateMessage(c, channel, locale), ai: false, warning: "A IA recusou o pedido; foi usado o modelo de mensagem padrão." };
    }
    const text = response.content
      .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
      .map((b) => b.text)
      .join("\n")
      .trim();
    if (!text) throw new Error("Resposta vazia");
    return { ...parse(text, channel), ai: true };
  } catch (err) {
    let warning = "Não foi possível contactar a IA; foi usado o modelo de mensagem padrão.";
    if (err instanceof Anthropic.AuthenticationError) warning = "Chave da API Anthropic inválida. Foi usado o modelo de mensagem padrão.";
    else if (err instanceof Anthropic.RateLimitError) warning = "Limite de pedidos à IA atingido. Foi usado o modelo de mensagem padrão.";
    else if (err instanceof Anthropic.APIError) warning = `Erro da IA (${err.status}). Foi usado o modelo de mensagem padrão.`;
    console.error("[LeadRadar] generateMessage:", err);
    return { ...templateMessage(c, channel, locale), ai: false, warning };
  }
}

/** Mensagem sem IA (fallback), mas ainda personalizada com dados reais da empresa. */
export function templateMessage(c: MessageContext, channel: Channel, locale: Locale): { subject: string | null; content: string } {
  const br = locale === "pt-BR";
  const first = c.senderName.split(" ")[0];
  const what = (c.niche || c.category || "o vosso serviço").toLowerCase();
  const where = c.city ? ` em ${c.city}` : "";
  const query = `'${what}${where}'`;
  const you = br ? "vocês" : "vos";
  const youFind = br ? "não encontra vocês" : "não vos encontra";

  let hook: string;
  switch (c.status) {
    case "social":
      hook = `Reparei que divulgam o vosso trabalho só pelo ${c.socialPlatform ?? "Instagram"}. Quem pesquisa ${query} no Google ${youFind} e acaba por ${br ? "agendar" : "marcar"} noutro sítio.`;
      break;
    case "none":
      hook = c.rating !== null && c.reviewCount > 0
        ? `Vi que têm ${c.rating.toFixed(1).replace(".", ",")} estrelas com ${c.reviewCount} avaliações no Google, mas não têm site. Quem pesquisa ${query} e quer ver preços ou serviços acaba por escolher quem tem.`
        : `Reparei que ainda não têm site. Quem pesquisa ${query} no Google ${youFind} e acaba por escolher outro sítio.`;
      break;
    case "error":
      hook = `Tentei abrir o vosso site e ele não carrega. Quem ${br ? "procura vocês" : "vos procura"} no Google encontra uma página em erro e acaba por desistir.`;
      break;
    case "weak":
      hook = `Estive a ver o vosso site e reparei num detalhe: ${(c.issues[0] ?? "não está adaptado a celular").toLowerCase()}. Hoje a maioria das pessoas pesquisa pelo ${br ? "celular" : "telemóvel"} e sai quando a página não ajuda.`;
      break;
    default:
      hook = `Estive a ver a vossa presença online e tenho uma ou duas ideias para trazer mais clientes através do Google.`;
  }

  const emailAsk = br ? `Posso mostrar pra ${you} uma ideia de como ficaria?` : `Posso mostrar-${you} uma ideia de como ficaria?`;
  const ask = br
    ? `Já fiz o site pra vocês. Querem ver num vídeo que envio aqui?`
    : `Já fiz o site para vocês. Querem ver num vídeo que envio aqui?`;
  const hello = br ? `Olá, tudo bem? Daqui fala o ${first}.` : `Olá! Daqui fala o ${first}.`;

  if (channel === "whatsapp") {
    return { subject: null, content: `${hello} ${hook} ${ask}` };
  }
  return {
    subject: `${c.name}: ${c.status === "weak" ? "uma melhoria rápida no site" : "clientes que vos procuram no Google"}`,
    content: `Olá, equipa ${c.name},\n\nDaqui fala o ${first}. ${hook}\n\nCrio sites rápidos, seguros e pensados para ${br ? "celular" : "telemóvel"}, com os vossos serviços, avaliações e um botão direto para ${br ? "agendar" : "marcar"}.\n\n${emailAsk} Leva menos de 10 minutos.\n\nObrigado,\n${first}`,
  };
}
