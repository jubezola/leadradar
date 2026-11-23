"use client";

import { useActionState, useRef, useState } from "react";
import Link from "next/link";
import { Check, History, Loader2, Radar } from "lucide-react";
import { searchAction } from "@/app/actions";
import { ANY_NICHE, isAnyNiche } from "@/lib/niche";
import { COUNTRIES, COUNTRY_IDS, type Country } from "@/lib/country";

const NICHES: Record<Country, string[]> = {
  PT: [
    "Esteticista", "Cabeleireiro", "Barbearia", "Restaurante", "Dentista", "Fisioterapeuta",
    "Personal trainer", "Canalizador", "Oficina auto", "Pastelaria", "Clínica veterinária", "Advogado",
  ],
  BR: [
    "Clínica de estética", "Salão de beleza", "Barbearia", "Restaurante", "Dentista", "Fisioterapeuta",
    "Academia", "Encanador", "Oficina mecânica", "Padaria", "Pet shop", "Advogado",
  ],
};

const DEPTHS = [
  { id: "normal", label: "Rápida", hint: "até ~60 empresas · 3 pedidos ao Google" },
  { id: "alargada", label: "Alargada", hint: "até ~300 empresas · até 30 pedidos" },
  { id: "maxima", label: "Máxima", hint: "o máximo possível (até ~1.000) · até 120 pedidos" },
] as const;

export function SearchForm({ demo, defaultCountry = "PT" }: { demo: boolean; defaultCountry?: Country }) {
  const [state, action, pending] = useActionState(searchAction, undefined);
  const [country, setCountry] = useState<Country>(defaultCountry);
  const [depth, setDepth] = useState<(typeof DEPTHS)[number]["id"]>("maxima");
  const [niche, setNiche] = useState("");
  const [anyNiche, setAnyNiche] = useState(false);
  const nicheValue = anyNiche ? ANY_NICHE : niche;
  const [city, setCity] = useState("");
  const forceRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const dup = state?.duplicate;
  const dupMatches =
    dup && dup.country === country && dup.niche.toLowerCase() === nicheValue.trim().toLowerCase() && dup.city.toLowerCase() === city.trim().toLowerCase();

  return (
    <form ref={formRef} action={action} className="card p-5 md:p-6">
      <input ref={forceRef} type="hidden" name="force" value="0" />
      <input type="hidden" name="country" value={country} />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <span className="label mb-0">País</span>
        <div role="radiogroup" aria-label="País" className="inline-flex rounded-xl border border-ink-200 p-1">
          {COUNTRY_IDS.map((c) => (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={country === c}
              onClick={() => setCountry(c)}
              className={`rounded-lg px-4 py-1.5 text-sm font-medium transition ${country === c ? "bg-ink-950 text-white" : "text-ink-600 hover:bg-ink-50"}`}
            >
              {COUNTRIES[c].name}
            </button>
          ))}
        </div>
      </div>
      <div className="grid gap-4 md:grid-cols-[1fr_1fr_auto] md:items-end">
        <div>
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="niche" className="label">Nicho</label>
            <button
              type="button"
              onClick={() => setAnyNiche((v) => !v)}
              aria-pressed={anyNiche}
              className={`mb-1.5 inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium transition ${anyNiche ? "border-signal-500 bg-signal-50 text-signal-700" : "border-ink-200 text-ink-500 hover:border-ink-300"}`}
            >
              {anyNiche && <Check className="h-3 w-3" />} Qualquer
            </button>
          </div>
          {anyNiche && <input type="hidden" name="niche" value={ANY_NICHE} />}
          <input
            id="niche"
            name={anyNiche ? undefined : "niche"}
            list="niches"
            required={!anyNiche}
            disabled={anyNiche}
            minLength={2}
            maxLength={80}
            placeholder={anyNiche ? "Qualquer nicho (todas as empresas)" : "ex.: Esteticista"}
            className="input disabled:cursor-not-allowed disabled:bg-ink-50"
            value={anyNiche ? "" : niche}
            onChange={(e) => {
              if (isAnyNiche(e.target.value)) {
                setAnyNiche(true);
                setNiche("");
              } else setNiche(e.target.value);
            }}
          />
          <datalist id="niches">
            <option value={ANY_NICHE} />
            {NICHES[country].map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
        </div>
        <div>
          <label htmlFor="city" className="label">Cidade</label>
          <input id="city" name="city" required minLength={2} maxLength={80} placeholder={`ex.: ${COUNTRIES[country].cityExample}`} className="input" value={city} onChange={(e) => setCity(e.target.value)} />
        </div>
        <button type="submit" disabled={pending} className="btn-signal h-[42px] px-6">
          {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Radar className="h-4 w-4" />}
          {pending ? "A procurar…" : "Procurar empresas"}
        </button>
      </div>

      <fieldset className="mt-5">
        <legend className="label">Profundidade da pesquisa</legend>
        <input type="hidden" name="depth" value={depth} />
        <div className="grid gap-2 sm:grid-cols-3">
          {DEPTHS.map((d) => (
            <button
              key={d.id}
              type="button"
              onClick={() => setDepth(d.id)}
              aria-pressed={depth === d.id}
              className={`rounded-xl border px-3.5 py-2.5 text-left transition ${depth === d.id ? "border-signal-500 bg-signal-50 ring-2 ring-signal-100" : "border-ink-200 hover:border-ink-300"}`}
            >
              <span className="block text-sm font-medium">{d.label}</span>
              <span className="block text-xs text-ink-500">{d.hint}</span>
            </button>
          ))}
        </div>
        {!demo && depth !== "normal" && (
          <p className="mt-2 text-xs text-ink-500">
            {anyNiche
              ? "Com \"Qualquer\", são pesquisados vários ramos comuns (restaurantes, clínicas, oficinas, lojas…) um a um."
              : "Para passar o limite de 60 resultados da Google, a cidade é dividida em zonas e cada zona é pesquisada à parte."}{" "}
            Cada pedido conta para a quota/faturação da sua chave Google Places.
          </p>
        )}
      </fieldset>

      {pending && (
        <p className="mt-4 text-sm text-ink-500">
          A procurar empresas em {COUNTRIES[country].name}{anyNiche ? " de todos os ramos" : depth !== "normal" ? " zona a zona" : ""}. Pode demorar até um minuto. A análise dos sites continua depois, na página de resultados.
        </p>
      )}
      {dup && dupMatches && !pending && (
        <div className="mt-4 rounded-xl border border-signal-100 bg-signal-50 p-4 text-sm text-signal-700">
          <p className="flex items-center gap-2 font-medium">
            <History className="h-4 w-4" /> Já existe uma pesquisa de “{dup.niche}” em {dup.city} ({COUNTRIES[dup.country].name})
          </p>
          <p className="mt-1">
            {dup.count} empresas, feita por {dup.by}. Pode ver os resultados sem gastar créditos do Google.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Link href={`/app/pesquisa/${dup.id}`} className="btn-signal py-2">Ver resultados anteriores</Link>
            <button
              type="button"
              className="btn-ghost py-2"
              onClick={() => {
                if (forceRef.current) forceRef.current.value = "1";
                formRef.current?.requestSubmit();
              }}
            >
              Pesquisar de novo (gasta créditos)
            </button>
          </div>
        </div>
      )}
      {state?.error && (
        <p role="alert" className="mt-4 rounded-xl bg-hot-50 px-3.5 py-2.5 text-sm text-hot-700">
          {state.error}
        </p>
      )}
    </form>
  );
}
