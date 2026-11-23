import "server-only";
import { all, get, run } from "./db";

export const SETTING_KEYS = {
  googlePlaces: "GOOGLE_PLACES_API_KEY",
  pagespeed: "PAGESPEED_API_KEY",
  anthropic: "ANTHROPIC_API_KEY",
  defaultLocale: "DEFAULT_LOCALE",
} as const;

export type SettingKey = (typeof SETTING_KEYS)[keyof typeof SETTING_KEYS];

/** Valor guardado nas configurações; se estiver vazio, usa a variável de ambiente com o mesmo nome. */
export async function getSetting(key: SettingKey): Promise<string | undefined> {
  const row = await get<{ value: string | null }>(`SELECT value FROM settings WHERE key = ?`, [key]);
  const v = row?.value?.trim();
  return v || process.env[key]?.trim() || undefined;
}

export async function setSetting(key: SettingKey, value: string | null) {
  await run(
    `INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [key, value?.trim() || null],
  );
}

export async function settingSources(): Promise<Record<string, "db" | "env" | "none">> {
  const rows = await all<{ key: string; value: string | null }>(`SELECT key, value FROM settings`);
  const map = new Map(rows.map((r) => [r.key, r.value]));
  const out: Record<string, "db" | "env" | "none"> = {};
  for (const k of Object.values(SETTING_KEYS)) {
    out[k] = map.get(k)?.trim() ? "db" : process.env[k]?.trim() ? "env" : "none";
  }
  return out;
}

export async function defaultLocale(): Promise<"pt-PT" | "pt-BR"> {
  return (await getSetting(SETTING_KEYS.defaultLocale)) === "pt-BR" ? "pt-BR" : "pt-PT";
}
