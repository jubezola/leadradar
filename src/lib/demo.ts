import "server-only";
import type { FoundBusiness } from "./places";
import type { DiagnosisResult } from "./diagnose";
import { isAnyNiche } from "./niche";

/**
 * Modo demonstração: gera empresas fictícias (mas plausíveis) quando não há chave da Google Places API.
 * Os dados são determinísticos para o mesmo nicho + cidade, e ficam marcados como "demo" na interface.
 */

function rng(seedStr: string) {
  let h = 1779033703 ^ seedStr.length;
  for (let i = 0; i < seedStr.length; i++) {
    h = Math.imul(h ^ seedStr.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
}

const BR_CITIES = [
  "são paulo", "sao paulo", "rio de janeiro", "belo horizonte", "brasília", "brasilia", "salvador", "fortaleza",
  "curitiba", "recife", "porto alegre", "manaus", "goiânia", "goiania", "campinas", "florianópolis",
  "florianopolis", "vitória", "vitoria", "natal", "belém", "belem", "santos", "niterói", "niteroi",
];

export const isBrazil = (city: string) => BR_CITIES.includes(city.trim().toLowerCase());

const FIRST = ["Ana", "Marta", "Joana", "Rita", "Carla", "Sofia", "Inês", "Beatriz", "Paula", "Helena", "Luísa", "Camila", "Fernanda", "Juliana", "Patrícia", "Rui", "João", "Pedro", "Miguel", "Tiago", "Bruno", "Ricardo", "Lucas", "Rafael"];
const LAST = ["Silva", "Santos", "Ferreira", "Costa", "Oliveira", "Martins", "Rodrigues", "Sousa", "Almeida", "Pereira", "Carvalho", "Lopes", "Mendes", "Ribeiro", "Gomes", "Nunes"];
const WORDS = ["Essência", "Harmonia", "Bem-Estar", "Elegance", "Prime", "Central", "Bela Vista", "Aurora", "Jardim", "Atlântico", "Lumina", "Vida", "Arte", "Natural", "Premium", "Mais"];
const STREETS_PT = ["Rua Augusta", "Av. da Liberdade", "Rua do Carmo", "Av. da República", "Rua Garrett", "Rua da Prata", "Av. Almirante Reis", "Rua de Santa Catarina", "Rua Direita", "Rua das Flores", "Av. de Roma", "Rua de Cedofeita"];
const STREETS_BR = ["Av. Paulista", "Rua Oscar Freire", "Av. Atlântica", "Rua Augusta", "Av. Brasil", "Rua das Flores", "Av. Sete de Setembro", "Rua XV de Novembro", "Av. Rio Branco", "Rua da Consolação"];

const pick = <T,>(r: () => number, arr: readonly T[]) => arr[Math.floor(r() * arr.length)];
const slug = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 22);
const titleCase = (s: string) => s.trim().replace(/\s+/g, " ").replace(/(^|\s)\S/g, (c) => c.toUpperCase());

function makeName(r: () => number, niche: string) {
  const n = titleCase(niche);
  switch (Math.floor(r() * 6)) {
    case 0: return `${n} ${pick(r, WORDS)}`;
    case 1: return `${pick(r, FIRST)} ${pick(r, LAST)} ${n}`;
    case 2: return `Studio ${pick(r, FIRST)} ${pick(r, LAST)}`;
    case 3: return `${pick(r, WORDS)} ${n}`;
    case 4: return `Espaço ${pick(r, WORDS)}`;
    default: return `${n} ${pick(r, FIRST)}`;
  }
}

function phone(r: () => number, br: boolean) {
  const d = (n: number) => Array.from({ length: n }, () => Math.floor(r() * 10)).join("");
  return br ? `+55 11 9${d(4)}-${d(4)}` : `+351 9${pick(r, ["1", "2", "3", "6"])}${d(1)} ${d(3)} ${d(3)}`;
}

const ANY_DEMO_NICHES = ["Restaurante", "Cabeleireiro", "Barbearia", "Esteticista", "Dentista", "Oficina", "Pastelaria", "Ginásio", "Clínica", "Florista"];

export type DemoBusiness = FoundBusiness & { demoDiagnosis: DiagnosisResult };

export function demoSearch(niche: string, city: string, count = 24): DemoBusiness[] {
  const r = rng(`${niche.toLowerCase()}|${city.toLowerCase()}`);
  const br = isBrazil(city);
  const tld = br ? "com.br" : "pt";
  const used = new Set<string>();
  const out: DemoBusiness[] = [];

  while (out.length < count) {
    const bizNiche = isAnyNiche(niche) ? pick(r, ANY_DEMO_NICHES) : niche;
    const name = makeName(r, bizNiche);
    if (used.has(name)) continue;
    used.add(name);
    const handle = slug(name);

    const roll = r();
    let website: string | null = null;
    let diag: DiagnosisResult;
    if (roll < 0.34) {
      diag = { status: "none", https: null, loadMs: null, mobileFriendly: null, pagespeedScore: null, socialPlatform: null, issues: [] };
    } else if (roll < 0.58) {
      website = `https://www.instagram.com/${handle}`;
      diag = { status: "social", https: null, loadMs: null, mobileFriendly: null, pagespeedScore: null, socialPlatform: "Instagram", issues: ["Só tem Instagram como presença online"] };
    } else if (roll < 0.68) {
      website = `https://www.facebook.com/${handle}`;
      diag = { status: "social", https: null, loadMs: null, mobileFriendly: null, pagespeedScore: null, socialPlatform: "Facebook", issues: ["Só tem uma página de Facebook como presença online"] };
    } else if (roll < 0.86) {
      const https = r() > 0.5;
      website = `${https ? "https" : "http"}://www.${handle}.${tld}`;
      const loadMs = 2500 + Math.floor(r() * 6000);
      const mobile = r() > 0.6;
      const issues: string[] = [];
      if (!https) issues.push("Sem HTTPS: o navegador mostra o aviso \"Não seguro\"");
      if (loadMs > 3000) issues.push(`Lento: demora ${(loadMs / 1000).toFixed(1)} s a carregar`);
      if (!mobile) issues.push("Não está adaptado a celular");
      diag = { status: issues.length ? "weak" : "ok", https, loadMs, mobileFriendly: mobile, pagespeedScore: 20 + Math.floor(r() * 35), socialPlatform: null, issues };
    } else {
      website = `https://www.${handle}.${tld}`;
      diag = { status: "ok", https: true, loadMs: 600 + Math.floor(r() * 1400), mobileFriendly: true, pagespeedScore: 70 + Math.floor(r() * 28), socialPlatform: null, issues: [] };
    }

    const reviewCount = Math.floor(Math.pow(r(), 1.8) * 320);
    out.push({
      placeId: `demo:${slug(city)}:${handle}`,
      name,
      address: `${pick(r, br ? STREETS_BR : STREETS_PT)}, ${1 + Math.floor(r() * 240)}, ${titleCase(city)}`,
      phone: r() > 0.08 ? phone(r, br) : null,
      website,
      rating: reviewCount === 0 ? null : Math.round((3.4 + r() * 1.6) * 10) / 10,
      reviewCount,
      category: titleCase(bizNiche),
      mapsUrl: null,
      demoDiagnosis: diag,
    });
  }
  return out;
}
