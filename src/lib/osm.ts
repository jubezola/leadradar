import "server-only";
// Pesquisa GRÁTIS e SEM CHAVE no OpenStreetMap (Nominatim para a cidade + Overpass para as empresas).
// Usada quando não há chave Google ou quando a Google falha (ex.: quota diária esgotada).
// Dados © OpenStreetMap contributors (ODbL). Sem rating/avaliações.
import type { FoundBusiness } from "./places";
import { isAnyNiche } from "./niche";
import { COUNTRIES, type Country } from "./country";

const UA = "LeadRadar/0.1 (ferramenta interna de prospeccao)";
const OVERPASS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
];

/** Palavras do nicho (sem acentos) → etiquetas OSM. */
const KEYWORD_TAGS: [RegExp, string[]][] = [
  [/canaliz|encanad|desentup|picheleir|hidraulic/, ['["craft"="plumber"]', '["shop"="plumber"]']],
  [/eletric|electric/, ['["craft"="electrician"]']],
  [/serralh|chaveir|fechadur/, ['["craft"="locksmith"]', '["shop"="locksmith"]', '["craft"="metal_construction"]']],
  [/remodel|obras|reforma|construc|construtor|empreiteir|pedreir/, ['["craft"="builder"]', '["office"="construction_company"]', '["craft"="tiler"]', '["craft"="plasterer"]']],
  [/pintor|pintura/, ['["craft"="painter"]']],
  [/carpint|marcener/, ['["craft"="carpenter"]', '["craft"="joiner"]']],
  [/telhad/, ['["craft"="roofer"]']],
  [/dentist|dentar|odonto/, ['["amenity"="dentist"]', '["healthcare"="dentist"]']],
  [/clinica|medic|consultori/, ['["amenity"="clinic"]', '["amenity"="doctors"]', '["healthcare"="clinic"]']],
  [/fisioter/, ['["healthcare"="physiotherapist"]']],
  [/psicolog/, ['["healthcare"="psychotherapist"]']],
  [/nutricion/, ['["healthcare"="nutrition_counselling"]']],
  [/veterinar|pet ?shop|petshop/, ['["amenity"="veterinary"]', '["shop"="pet"]']],
  [/farmac/, ['["amenity"="pharmacy"]']],
  [/oficina|mecanic|automove|auto ?center|borrachar|funilar/, ['["shop"="car_repair"]', '["craft"="car_repair"]', '["shop"="tyres"]']],
  [/lava ?(jato|auto)|lavagem/, ['["amenity"="car_wash"]']],
  [/stand|concessionar/, ['["shop"="car"]']],
  [/cabeleir|barbear|barber|salao/, ['["shop"="hairdresser"]']],
  [/estetic|beleza|spa|massag/, ['["shop"="beauty"]', '["shop"="massage"]', '["leisure"="spa"]']],
  [/unha|manicur|nail/, ['["shop"="beauty"]']],
  [/ginasio|academia|gym|crossfit|pilates/, ['["leisure"="fitness_centre"]', '["leisure"="sports_centre"]']],
  [/restaurant|pizzar|hamburg|churrasc|sushi|lanchonet|acai/, ['["amenity"="restaurant"]', '["amenity"="fast_food"]']],
  [/cafe|cafetaria|pastelaria|padaria/, ['["amenity"="cafe"]', '["shop"="bakery"]', '["shop"="pastry"]']],
  [/bar\b|pub/, ['["amenity"="bar"]', '["amenity"="pub"]']],
  [/advog/, ['["office"="lawyer"]']],
  [/contabil|contador/, ['["office"="accountant"]']],
  [/imobiliar|corretor/, ['["office"="estate_agent"]', '["shop"="estate_agent"]']],
  [/seguro/, ['["office"="insurance"]']],
  [/escola|colegio|explica|idioma|ingles/, ['["amenity"="school"]', '["amenity"="language_school"]', '["amenity"="prep_school"]']],
  [/conducao|auto ?escola|autoescola/, ['["amenity"="driving_school"]']],
  [/hotel|pousada|alojamento|hostel/, ['["tourism"="hotel"]', '["tourism"="guest_house"]', '["tourism"="hostel"]']],
  [/florist|flores|floricult/, ['["shop"="florist"]']],
  [/otica|optic/, ['["shop"="optician"]']],
  [/roupa|moda|boutique/, ['["shop"="clothes"]', '["shop"="boutique"]']],
  [/sapat|calcad/, ['["shop"="shoes"]']],
  [/joalh|ourivesar/, ['["shop"="jewelry"]']],
  [/movei|mobilia/, ['["shop"="furniture"]']],
  [/ferrage|bricolage/, ['["shop"="hardware"]', '["shop"="doityourself"]']],
  [/lavandar/, ['["shop"="laundry"]', '["shop"="dry_cleaning"]']],
  [/fotograf/, ['["craft"="photographer"]', '["shop"="photo"]']],
  [/tatuag|tattoo/, ['["shop"="tattoo"]']],
  [/mudanc/, ['["office"="moving_company"]']],
  [/informatic|telemove|celular|eletronic/, ['["shop"="computer"]', '["shop"="mobile_phone"]', '["shop"="electronics"]']],
  [/supermerc|mercearia|minimerc|mercadinho|hortifruti/, ['["shop"="supermarket"]', '["shop"="convenience"]', '["shop"="greengrocer"]']],
  [/acougue|talho/, ['["shop"="butcher"]']],
];

const strip = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Regex tolerante a acentos com o radical de cada palavra relevante ("canalizador" → "can[aáàâã]l[iíì]z[aáàâã]"). */
function nameRegexes(niche: string): string[] {
  const stop = new Set(["para", "com", "sem", "dos", "das", "de", "do", "da", "em", "e", "loja", "empresa", "empresas", "servicos", "servico"]);
  const cls: Record<string, string> = { a: "[aáàâã]", e: "[eéê]", i: "[iíì]", o: "[oóôõ]", u: "[uúü]", c: "[cç]" };
  return strip(niche)
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 4 && !stop.has(w))
    .slice(0, 3)
    .map((w) => [...w.slice(0, Math.max(5, Math.min(w.length - 3, 8)))].map((ch) => cls[ch] ?? ch).join(""));
}

type Geo = { areaId: number | null; bbox: [number, number, number, number] | null };

async function geocodeCity(city: string, country: Country): Promise<Geo> {
  const u = new URL("https://nominatim.openstreetmap.org/search");
  u.searchParams.set("q", city);
  u.searchParams.set("format", "jsonv2");
  u.searchParams.set("limit", "5");
  u.searchParams.set("accept-language", COUNTRIES[country].lang);
  u.searchParams.set("countrycodes", country.toLowerCase()); // só o país escolhido
  const res = await fetch(u, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(10_000), cache: "no-store" });
  if (!res.ok) throw new Error(`Não consegui localizar a cidade (Nominatim ${res.status}).`);
  const rows = (await res.json()) as Array<{ osm_type: string; osm_id: number; boundingbox: string[] }>;
  if (!rows.length) throw new Error(`Não encontrei a cidade "${city}" em ${COUNTRIES[country].name}. Escreve só o nome da cidade (ex.: "${COUNTRIES[country].cityExample}").`);
  const rel = rows.find((r) => r.osm_type === "relation");
  const r = rel ?? rows[0];
  const [s, n, w, e] = r.boundingbox.map(Number);
  return { areaId: rel ? 3_600_000_000 + rel.osm_id : null, bbox: [s, w, n, e] };
}

type El = { type: string; id: number; lat?: number; lon?: number; center?: { lat: number; lon: number }; tags?: Record<string, string> };

/**
 * Pergunta aos 3 servidores Overpass AO MESMO TEMPO e fica com a primeira resposta válida
 * (antes eram tentados um a um e uma pesquisa podia demorar mais de 3 minutos até falhar).
 */
async function overpass(query: string): Promise<El[]> {
  const ctrl = new AbortController();
  const attempt = async (url: string) => {
    const res = await fetch(url, {
      method: "POST",
      // O servidor principal recusa (406) user-agents genéricos: manter um identificável.
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json", "user-agent": UA },
      body: new URLSearchParams({ data: query }).toString(),
      signal: AbortSignal.any([ctrl.signal, AbortSignal.timeout(110_000)]),
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`Overpass ${res.status}`);
    const json = (await res.json()) as { elements?: El[]; remark?: string };
    // "remark" com runtime error = o servidor desistiu a meio (resposta incompleta).
    if (json.remark && /runtime error|timed out/i.test(json.remark)) throw new Error("Overpass sem tempo");
    return json.elements ?? [];
  };
  try {
    const els = await Promise.any(OVERPASS.map(attempt));
    ctrl.abort(); // cancela os outros pedidos
    return els;
  } catch (e) {
    const first = (e as AggregateError).errors?.[0] as Error | undefined;
    throw new Error(`O OpenStreetMap está indisponível de momento (${first?.message ?? "erro"}). Tenta daqui a 1 minuto.`);
  }
}

const first = (v?: string) => v?.split(";")[0]?.trim() || null;
const withScheme = (u: string | null) => (u ? (/^https?:\/\//i.test(u) ? u : `https://${u}`) : null);

export async function searchOsm(niche: string, city: string, country: Country = "PT"): Promise<{ businesses: FoundBusiness[]; requests: number }> {
  const geo = await geocodeCity(city, country);
  const any = isAnyNiche(niche);
  const n = strip(niche);
  const tags = any ? [] : [...new Set(KEYWORD_TAGS.filter(([re]) => re.test(n)).flatMap(([, t]) => t))];
  const names = any ? [] : nameRegexes(niche);
  if (!any && !tags.length && !names.length) throw new Error("Escreve um nicho mais concreto (ex.: \"dentistas\", \"oficinas\").");

  const scope = geo.areaId ? "(area.c)" : `(${geo.bbox!.join(",")})`;
  const head = geo.areaId ? `area(id:${geo.areaId})->.c;` : "";
  const q = (lines: string[], limit = "") => `[out:json][timeout:90];${head}(${lines.join("")});out center tags${limit};`;
  let els: El[];
  if (any) {
    // "Qualquer": todos os negócios com nome e contacto (telefone ou site), para não trazer milhares de sítios sem utilidade.
    els = await overpass(
      q(
        ["shop", "craft", "office", "healthcare", "leisure", "amenity"].flatMap((k) => [
          `nwr["${k}"]["name"]["phone"]${scope};`,
          `nwr["${k}"]["name"]["contact:phone"]${scope};`,
          `nwr["${k}"]["name"]["website"]${scope};`,
        ]),
        " 1500",
      ),
    );
  } else {
    // Etiquetas (leve) e nome (pesado em cidades grandes, ex.: São Paulo) correm em paralelo.
    // Se uma das partes esgotar o tempo, fica-se com a outra em vez de falhar a pesquisa toda.
    const byName = names.flatMap((re) =>
      ["shop", "craft", "office", "amenity", "healthcare", "leisure"].map((k) => `nwr["${k}"]["name"~"${re}",i]${scope};`),
    );
    const parts = await Promise.allSettled([
      tags.length ? overpass(q(tags.map((t) => `nwr${t}${scope};`))) : Promise.resolve([] as El[]),
      byName.length ? overpass(q(byName)) : Promise.resolve([] as El[]),
    ]);
    const ok = parts.filter((p): p is PromiseFulfilledResult<El[]> => p.status === "fulfilled");
    if (!ok.length) throw (parts[0] as PromiseRejectedResult).reason;
    els = ok.flatMap((p) => p.value);
  }

  const seen = new Set<string>();
  const businesses: FoundBusiness[] = [];
  for (const e of els) {
    const t = e.tags ?? {};
    const name = t.name ?? t.brand;
    if (!name) continue;
    if (Object.keys(t).some((k) => /^(disused|abandoned|was):/.test(k))) continue;
    const placeId = `osm:${e.type[0]}${e.id}`;
    if (seen.has(placeId)) continue;
    seen.add(placeId);
    const street = [t["addr:street"], t["addr:housenumber"]].filter(Boolean).join(" ");
    const town = [t["addr:postcode"], t["addr:city"] ?? t["addr:place"]].filter(Boolean).join(" ");
    const address = [street, town].filter(Boolean).join(", ") || null;
    const lat = e.lat ?? e.center?.lat;
    const lon = e.lon ?? e.center?.lon;
    const q = encodeURIComponent(`${name} ${address ?? city} ${COUNTRIES[country].name}`);
    businesses.push({
      placeId,
      name,
      address,
      phone: first(t.phone) ?? first(t["contact:phone"]) ?? first(t.mobile) ?? first(t["contact:mobile"]) ?? first(t["contact:whatsapp"]),
      website: withScheme(first(t.website) ?? first(t["contact:website"]) ?? first(t.url) ?? first(t["contact:facebook"]) ?? first(t["contact:instagram"])),
      rating: null,
      reviewCount: 0,
      category: t.craft ?? t.shop ?? t.amenity ?? t.office ?? t.healthcare ?? t.leisure ?? t.tourism ?? null,
      mapsUrl: lat !== undefined ? `https://www.google.com/maps/search/?api=1&query=${q}` : null,
    });
  }
  return { businesses, requests: 2 };
}
