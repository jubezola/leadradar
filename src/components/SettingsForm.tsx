"use client";

import { useActionState } from "react";
import { Loader2 } from "lucide-react";
import { saveSettingsAction } from "@/app/actions";

type Source = "db" | "env" | "none";

const KEYS: { key: string; label: string; help: string; link: string }[] = [
  {
    key: "GOOGLE_PLACES_API_KEY",
    label: "Google Places API",
    help: "Usada para encontrar as empresas. Sem ela, a pesquisa funciona em modo demonstração.",
    link: "https://console.cloud.google.com/apis/library/places.googleapis.com",
  },
  {
    key: "PAGESPEED_API_KEY",
    label: "Google PageSpeed Insights",
    help: "Opcional. Mede a velocidade real no celular quando reanalisa uma empresa.",
    link: "https://developers.google.com/speed/docs/insights/v5/get-started",
  },
  {
    key: "ANTHROPIC_API_KEY",
    label: "Anthropic (Claude)",
    help: "Usada para escrever as mensagens personalizadas. Sem ela, é usado um modelo de mensagem padrão.",
    link: "https://console.anthropic.com/settings/keys",
  },
];

const SOURCE_LABEL: Record<Source, { text: string; cls: string }> = {
  db: { text: "Configurada aqui", cls: "bg-signal-50 text-signal-700" },
  env: { text: "Via variável de ambiente", cls: "bg-signal-50 text-signal-700" },
  none: { text: "Não configurada", cls: "bg-ink-100 text-ink-500" },
};

export function SettingsForm({ sources, locale }: { sources: Record<string, Source>; locale: "pt-PT" | "pt-BR" }) {
  const [state, action, pending] = useActionState(saveSettingsAction, undefined);
  return (
    <form action={action} className="space-y-6">
      <section className="card divide-y divide-ink-100">
        {KEYS.map((k) => {
          const src = sources[k.key] ?? "none";
          return (
            <div key={k.key} className="grid gap-3 p-5 md:grid-cols-[1fr_1.2fr] md:p-6">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-medium">{k.label}</h3>
                  <span className={`rounded-full px-2 py-0.5 text-xs ${SOURCE_LABEL[src].cls}`}>{SOURCE_LABEL[src].text}</span>
                </div>
                <p className="mt-1 text-sm text-ink-500">{k.help}</p>
                <a href={k.link} target="_blank" rel="noopener noreferrer" className="mt-1 inline-block text-xs text-signal-600 hover:underline">
                  Obter chave →
                </a>
              </div>
              <div>
                <input
                  name={k.key}
                  type="password"
                  autoComplete="off"
                  placeholder={src === "none" ? "Colar a chave" : "•••••••• (deixe vazio para manter)"}
                  className="input font-mono"
                />
                {src === "db" && (
                  <label className="mt-2 flex items-center gap-2 text-xs text-ink-500">
                    <input type="checkbox" name={`clear_${k.key}`} className="accent-hot-500" /> Remover esta chave
                  </label>
                )}
              </div>
            </div>
          );
        })}
      </section>

      <section className="card grid gap-3 p-5 md:grid-cols-[1fr_1.2fr] md:p-6">
        <div>
          <h3 className="font-medium">Variante de português predefinida</h3>
          <p className="mt-1 text-sm text-ink-500">Usada nas mensagens geradas. Pode mudar-se em cada mensagem.</p>
        </div>
        <select name="DEFAULT_LOCALE" defaultValue={locale} className="input">
          <option value="pt-PT">Português de Portugal</option>
          <option value="pt-BR">Português do Brasil</option>
        </select>
      </section>

      <div className="flex items-center gap-4">
        <button disabled={pending} className="btn-primary px-6">
          {pending && <Loader2 className="h-4 w-4 animate-spin" />} Guardar configurações
        </button>
        {state?.ok && <span className="text-sm text-signal-700">{state.ok}</span>}
        {state?.error && <span className="text-sm text-hot-700">{state.error}</span>}
      </div>
    </form>
  );
}
