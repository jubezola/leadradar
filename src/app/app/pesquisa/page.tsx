import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { listSearches } from "@/lib/services";
import { PageHeader } from "@/components/PageHeader";
import { SearchForm } from "@/components/SearchForm";
import { DemoTag } from "@/components/Badges";
import { fmtDateTime } from "@/lib/format";
import { defaultLocale, getSetting, SETTING_KEYS } from "@/lib/settings";
import { COUNTRIES } from "@/lib/country";

export const metadata = { title: "Pesquisa | LeadRadar" };
export const maxDuration = 300;

export default async function SearchPage() {
  const user = await requireUser();
  const [searches, placesKey, locale] = await Promise.all([listSearches(user), getSetting(SETTING_KEYS.googlePlaces), defaultLocale()]);

  return (
    <>
      <PageHeader
        title="Pesquisa"
        subtitle="Escolha o país, um nicho e uma cidade. O LeadRadar encontra as empresas, analisa os sites e ordena-as por oportunidade."
      />
      {!placesKey && (
        <div className="mb-4 rounded-2xl border border-warm-100 bg-warm-50 p-4 text-sm text-warm-700">
          <p className="font-medium">Está em modo demonstração: as empresas são fictícias.</p>
          <p className="mt-1">
            Para pesquisar empresas reais (até ~1.000 por pesquisa), {user.role === "owner" ? (
              <a href="/app/configuracoes" className="font-medium underline">adicione a chave da Google Places API nas Configurações</a>
            ) : (
              "peça ao dono para adicionar a chave da Google Places API"
            )}.
          </p>
        </div>
      )}
      <SearchForm demo={!placesKey} defaultCountry={user.country === "BR" || user.country === "PT" ? user.country : locale === "pt-BR" ? "BR" : "PT"} />

      <section className="mt-10">
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-ink-500">Histórico</h2>
        {searches.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-ink-200 px-4 py-10 text-center text-sm text-ink-500">
            Ainda não fez nenhuma pesquisa.
          </p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {searches.map((s) => (
              <li key={s.id}>
                <Link href={`/app/pesquisa/${s.id}`} className="card block p-4 transition hover:border-signal-300">
                  <div className="flex items-start justify-between gap-3">
                    <p className="font-medium">
                      {s.niche} <span className="text-ink-400">em</span> {s.city}
                      <span className="ml-1.5 rounded bg-ink-100 px-1.5 py-0.5 align-middle text-[10px] font-semibold text-ink-500" title={COUNTRIES[s.country ?? "PT"].name}>
                        {s.country ?? "PT"}
                      </span>
                    </p>
                    {s.source === "demo" && <DemoTag />}
                  </div>
                  <p className="mt-2 text-sm text-ink-500">
                    {s.result_count} empresas · <span className="font-medium text-signal-600">{s.hot} quentes</span>
                  </p>
                  <p className="mt-1 text-xs text-ink-400">
                    {fmtDateTime(s.created_at)}
                    {user.role === "owner" && ` · ${s.user_name}`}
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
