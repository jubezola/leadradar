/** Valor especial do campo "Nicho": procura empresas de qualquer ramo na cidade. */
export const ANY_NICHE = "Qualquer";

export const isAnyNiche = (niche: string) => niche.trim().toLowerCase() === ANY_NICHE.toLowerCase();

/**
 * Ramos usados quando o nicho é "Qualquer" (a Google exige um texto de pesquisa,
 * por isso cobre-se a cidade com vários ramos comuns de pequenas empresas).
 */
/** Ramos para Portugal (vocabulário PT-PT). */
export const ANY_NICHE_QUERIES = [
  "restaurantes", "cafés e pastelarias", "cabeleireiros e barbearias", "estética e beleza", "dentistas",
  "clínicas", "fisioterapia", "ginásios", "oficinas auto", "lojas de roupa",
  "canalizadores", "eletricistas", "obras e remodelações", "advogados", "contabilistas",
  "imobiliárias", "clínicas veterinárias", "farmácias", "óticas", "floristas",
  "lavandarias", "escolas de condução", "explicações", "fotógrafos", "lojas de informática",
  "móveis e decoração", "padarias", "alojamento local", "seguros", "lojas",
];

/** Ramos para o Brasil (vocabulário PT-BR: "encanador", "academia", "autoescola"…). */
export const ANY_NICHE_QUERIES_BR = [
  "restaurantes", "lanchonetes", "padarias", "salões de beleza", "barbearias", "clínicas de estética", "dentistas",
  "clínicas médicas", "fisioterapia", "academias", "oficinas mecânicas", "lojas de roupa",
  "encanadores", "eletricistas", "reformas e construção", "advogados", "escritórios de contabilidade",
  "imobiliárias", "pet shops e veterinários", "farmácias", "óticas", "floriculturas",
  "lavanderias", "autoescolas", "escolas de idiomas", "fotógrafos", "assistência técnica de celular",
  "móveis planejados", "pousadas", "corretoras de seguros", "lojas",
];

export const anyNicheQueries = (country: "PT" | "BR") => (country === "BR" ? ANY_NICHE_QUERIES_BR : ANY_NICHE_QUERIES);
