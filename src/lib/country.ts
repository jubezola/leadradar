/** Países onde o LeadRadar pesquisa. Partilhado entre servidor e cliente. */
export type Country = "PT" | "BR";

export const COUNTRIES: Record<Country, { name: string; lang: "pt-PT" | "pt-BR"; cityExample: string }> = {
  PT: { name: "Portugal", lang: "pt-PT", cityExample: "Lisboa" },
  BR: { name: "Brasil", lang: "pt-BR", cityExample: "São Paulo" },
};

export const COUNTRY_IDS = Object.keys(COUNTRIES) as Country[];

export const parseCountry = (v: unknown): Country => (v === "BR" ? "BR" : "PT");

/** Variante de língua das mensagens para empresas deste país. */
export const localeOf = (c: Country) => COUNTRIES[c].lang;
