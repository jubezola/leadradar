import "server-only";
import { anyNicheQueries, isAnyNiche } from "./niche";
import { COUNTRIES, type Country } from "./country";

export type FoundBusiness = {
  placeId: string;
  name: string;
  address: string | null;
  phone: string | null;
  website: string | null;
  rating: number | null;
  reviewCount: number;
  category: string | null;
  mapsUrl: string | null;
};

export type SearchDepth = "normal" | "alargada" | "maxima";

/** Nº máximo de pedidos à Google Places API por pesquisa (cada página de 20 resultados conta 1). */
export const DEPTH_BUDGET: Record<SearchDepth, number> = { normal: 3, alargada: 30, maxima: 120 };

type ApiPlace = {
  id: string;
  displayName?: { text: string };
  formattedAddress?: string;
  nationalPhoneNumber?: string;
  internationalPhoneNumber?: string;
  websiteUri?: string;
  rating?: number;
  userRatingCount?: number;
  primaryTypeDisplayName?: { text: string };
  googleMapsUri?: string;
  businessStatus?: string;
};

type Rect = { low: { latitude: number; longitude: number }; high: { latitude: number; longitude: number } };

const FIELDS = [
  "places.id",
  "places.displayName",
  "places.formattedAddress",
  "places.nationalPhoneNumber",
  "places.internationalPhoneNumber",
  "places.websiteUri",
  "places.rating",
  "places.userRatingCount",
  "places.primaryTypeDisplayName",
  "places.googleMapsUri",
  "places.businessStatus",
  "nextPageToken",
].join(",");

const MAX_PAGES = 3; // limite da própria Google: 60 resultados por consulta

class Budget {
  used = 0;
  readonly max: number;
  constructor(max: number) {
    this.max = max;
  }
  get left() {
    return this.max - this.used;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Um pedido à Google, com novas tentativas quando a Google falha do lado dela (502/503/504, "service unavailable",
 * resposta em HTML). Erros definitivos (chave inválida, quota, pedido errado) não se repetem.
 */
async function call<T>(apiKey: string, fieldMask: string, body: object): Promise<T> {
  let lastError: Error | null = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    if (attempt) await sleep(600 * 2 ** (attempt - 1)); // 0,6 s · 1,2 s · 2,4 s
    let res: Response;
    try {
      res = await fetch("https://places.googleapis.com/v1/places:searchText", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Goog-Api-Key": apiKey, "X-Goog-FieldMask": fieldMask },
        body: JSON.stringify(body),
        cache: "no-store",
        signal: AbortSignal.timeout(25_000),
      });
    } catch (e) {
      lastError = new Error(`Google Places não respondeu (${(e as Error).message})`);
      continue;
    }
    const text = await res.text();
    let data: (T & { error?: { message: string } }) | null = null;
    try {
      data = JSON.parse(text);
    } catch {
      /* página de erro em HTML */
    }
    if (res.ok && data) return data;
    lastError = new Error(data?.error?.message || `Google Places respondeu ${res.status}`);
    const transient = res.status >= 500 || res.status === 429 || !data;
    if (!transient) break;
  }
  throw lastError ?? new Error("Google Places indisponível");
}

/** Uma consulta (até 3 páginas). Devolve os resultados e se ficou "saturada" (a Google tinha mais). */
/** Língua e região dos pedidos: os resultados vêm no português do país e a Google dá prioridade a esse país. */
const regionOf = (c: Country) => ({ languageCode: COUNTRIES[c].lang, regionCode: c });

async function queryAll(apiKey: string, country: Country, textQuery: string, budget: Budget, rect?: Rect, maxPages = MAX_PAGES) {
  const places: ApiPlace[] = [];
  let pageToken: string | undefined;
  let saturated = false;
  for (let page = 0; page < maxPages && budget.left > 0; page++) {
    budget.used++;
    const data = await call<{ places?: ApiPlace[]; nextPageToken?: string }>(apiKey, FIELDS, {
      textQuery,
      ...regionOf(country),
      pageSize: 20,
      ...(rect ? { locationRestriction: { rectangle: rect } } : {}),
      ...(pageToken ? { pageToken } : {}),
    });
    places.push(...(data.places ?? []));
    pageToken = data.nextPageToken;
    // A Google nunca indica que há mais de 60: se chegámos à 3.ª página cheia, assumimos que há mais nesta zona.
    if (page === MAX_PAGES - 1 && (data.places?.length ?? 0) >= 20) saturated = true;
    if (!pageToken) break;
  }
  return { places, saturated };
}

/** Área da cidade (viewport) para dividir em zonas. */
async function cityViewport(apiKey: string, country: Country, city: string, budget: Budget): Promise<Rect | null> {
  budget.used++;
  const data = await call<{ places?: Array<{ viewport?: Rect }> }>(apiKey, "places.viewport", {
    textQuery: `${city}, ${COUNTRIES[country].name}`,
    ...regionOf(country),
    pageSize: 1,
  });
  return data.places?.[0]?.viewport ?? null;
}

function split(r: Rect): Rect[] {
  const midLat = (r.low.latitude + r.high.latitude) / 2;
  const midLng = (r.low.longitude + r.high.longitude) / 2;
  return [
    { low: { latitude: r.low.latitude, longitude: r.low.longitude }, high: { latitude: midLat, longitude: midLng } },
    { low: { latitude: r.low.latitude, longitude: midLng }, high: { latitude: midLat, longitude: r.high.longitude } },
    { low: { latitude: midLat, longitude: r.low.longitude }, high: { latitude: r.high.latitude, longitude: midLng } },
    { low: { latitude: midLat, longitude: midLng }, high: { latitude: r.high.latitude, longitude: r.high.longitude } },
  ];
}

/**
 * Pesquisa o máximo de empresas possível.
 * A Google devolve no máximo 60 resultados por consulta; por isso, quando uma consulta "satura",
 * a área da cidade é dividida em 4 zonas e cada zona é pesquisada de novo (e subdividida se voltar a saturar),
 * até se esgotar o orçamento de pedidos. Os resultados são deduplicados pelo ID do Google.
 */
export async function searchPlaces(
  apiKey: string,
  niche: string,
  city: string,
  depth: SearchDepth = "maxima",
  country: Country = "PT",
): Promise<{ businesses: FoundBusiness[]; requests: number }> {
  // A cidade leva sempre o país ("Santa Maria, Brasil"), para não cair numa homónima do outro país.
  const where = `${city}, ${COUNTRIES[country].name}`;
  const budget = new Budget(DEPTH_BUDGET[depth]);
  const found = new Map<string, ApiPlace>();
  const add = (ps: ApiPlace[]) => ps.forEach((p) => found.set(p.id, p));

  if (isAnyNiche(niche)) {
    // "Qualquer": um ramo comum de cada vez, até se esgotar o orçamento.
    // Na pesquisa rápida usa-se só a 1.ª página de cada ramo para cobrir mais ramos.
    const pages = depth === "normal" ? 1 : MAX_PAGES;
    let failures = 0;
    let lastError: Error | null = null;
    for (const q of anyNicheQueries(country)) {
      if (budget.left <= 0) break;
      try {
        add((await queryAll(apiKey, country, `${q} em ${where}`, budget, undefined, pages)).places);
        failures = 0;
      } catch (e) {
        lastError = e as Error;
        // Um ramo que falha não estraga a pesquisa: passa ao seguinte. Três falhas seguidas = a Google está em baixo.
        if (++failures >= 3) break;
      }
    }
    if (!found.size && lastError) throw lastError;
    return { businesses: toBusinesses(found, country), requests: budget.used };
  }

  const first = await queryAll(apiKey, country, `${niche} em ${where}`, budget);
  add(first.places);

  if (first.saturated && budget.left > MAX_PAGES) {
    const viewport = await cityViewport(apiKey, country, city, budget).catch(() => null);
    if (viewport) {
      // Fila em largura: zonas grandes primeiro; até 4 zonas em paralelo.
      let queue: Array<{ rect: Rect; level: number }> = split(viewport).map((rect) => ({ rect, level: 1 }));
      while (queue.length && budget.left > 0) {
        const batch = queue.splice(0, 4);
        // Se a Google falhar a meio (ex.: quota esgotada), fica-se com o que já foi encontrado.
        let failed = false;
        const results = await Promise.all(
          batch.map(async (z) => {
            if (budget.left <= 0) return null;
            try {
              return { z, r: await queryAll(apiKey, country, niche, budget, z.rect) };
            } catch {
              failed = true;
              return null;
            }
          }),
        );
        if (failed) queue = [];
        for (const res of results) {
          if (!res) continue;
          add(res.r.places);
          if (res.r.saturated && res.z.level < 5) queue.push(...split(res.z.rect).map((rect) => ({ rect, level: res.z.level + 1 })));
        }
      }
    }
  }

  return { businesses: toBusinesses(found, country), requests: budget.used };
}

export type RefreshedPlace =
  | { state: "ok"; status: string; phone: string | null; website: string | null; rating: number | null; reviewCount: number }
  | { state: "gone" } // a Google já não conhece este ID (404)
  | { state: "error"; message: string };
/** Volta a consultar uma empresa na Google (Place Details) para confirmar estado, telefone, site e avaliação. */
export async function refreshPlace(apiKey: string, placeId: string): Promise<RefreshedPlace> {
  const mask = "businessStatus,nationalPhoneNumber,internationalPhoneNumber,websiteUri,rating,userRatingCount";
  let lastError = "Google Places indisponível";
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await sleep(600 * 2 ** (attempt - 1));
    let res: Response;
    try {
      res = await fetch(`https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}`, {
        headers: { "X-Goog-Api-Key": apiKey, "X-Goog-FieldMask": mask },
        cache: "no-store",
        signal: AbortSignal.timeout(15_000),
      });
    } catch (e) {
      lastError = `Google Places não respondeu (${(e as Error).message})`;
      continue;
    }
    if (res.status === 404) return { state: "gone" };
    const text = await res.text();
    let data: (Partial<ApiPlace> & { error?: { message: string } }) | null = null;
    try {
      data = JSON.parse(text);
    } catch {
      /* página de erro em HTML */
    }
    if (res.ok && data) {
      return {
        state: "ok",
        status: data.businessStatus ?? "OPERATIONAL",
        phone: data.internationalPhoneNumber ?? data.nationalPhoneNumber ?? null,
        website: data.websiteUri ?? null,
        rating: data.rating ?? null,
        reviewCount: data.userRatingCount ?? 0,
      };
    }
    lastError = data?.error?.message || `Google Places respondeu ${res.status}`;
    if (!(res.status >= 500 || res.status === 429 || !data)) break;
  }
  return { state: "error", message: lastError };
}
function toBusinesses(found: Map<string, ApiPlace>, country: Country): FoundBusiness[] {
  // Com regionCode, a Google tira o país das moradas do próprio país e só o escreve nas de fora
  // ("..., Portugal" numa pesquisa no Brasil). Por isso descarta-se quem termina com o nome de OUTRO país.
  const foreign = country === "BR" ? /,\s*(portugal|espanha|spain)\s*$/i : /,\s*(brasil|brazil|espanha|spain|españa)\s*$/i;
  const businesses: FoundBusiness[] = [];
  for (const p of found.values()) {
    if (p.businessStatus && p.businessStatus !== "OPERATIONAL") continue;
    if (p.formattedAddress && foreign.test(p.formattedAddress.trim())) continue;
    businesses.push({
      placeId: p.id,
      name: p.displayName?.text ?? "Sem nome",
      address: p.formattedAddress ?? null,
      phone: p.internationalPhoneNumber ?? p.nationalPhoneNumber ?? null,
      website: p.websiteUri ?? null,
      rating: p.rating ?? null,
      reviewCount: p.userRatingCount ?? 0,
      category: p.primaryTypeDisplayName?.text ?? null,
      mapsUrl: p.googleMapsUri ?? null,
    });
  }
  return businesses;
}
