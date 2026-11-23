import Link from "next/link";
import { notFound } from "next/navigation";
import { CheckCircle2, ChevronLeft, CircleAlert, ExternalLink, Globe, MapPin, Phone, XCircle } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { all } from "@/lib/db";
import {
  canAccessBusiness,
  getBusiness,
  getInteractions,
  getLeadByBusiness,
  getMessages,
  parseBreakdown,
  parseIssues,
} from "@/lib/services";
import { DIAG_LABEL } from "@/lib/constants";
import { isMobile, whatsappNumber } from "@/lib/score";
import { defaultLocale, getSetting, SETTING_KEYS } from "@/lib/settings";
import { fmtDateTime } from "@/lib/format";
import { DemoTag, DiagBadge, ScoreRing, Stars } from "@/components/Badges";
import { MessageComposer } from "@/components/MessageComposer";
import { LeadPanel } from "@/components/LeadPanel";
import { RediagnoseButton } from "@/components/RediagnoseButton";
import { ReverifyButton } from "@/components/ReverifyButton";

export const metadata = { title: "Empresa | LeadRadar" };

export default async function BusinessPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const id = Number((await params).id);
  if (!Number.isInteger(id) || !(await canAccessBusiness(user, id))) notFound();
  const b = await getBusiness(id);
  if (!b) notFound();

  const isOwner = user.role === "owner";
  const [lead, messages, locale, aiKey, psiKey] = await Promise.all([
    getLeadByBusiness(id),
    getMessages(id),
    defaultLocale(),
    getSetting(SETTING_KEYS.anthropic),
    getSetting(SETTING_KEYS.pagespeed),
  ]);
  const interactions = lead ? await getInteractions(lead.id) : [];
  const team = isOwner ? await all<{ id: number; name: string }>(`SELECT id, name FROM users WHERE active = 1 AND kind = 'team' ORDER BY role DESC, name`) : [];
  const issues = parseIssues(b.issues);
  const breakdown = parseBreakdown(b.breakdown);
  const lastMsg = messages[0];
  const lockedByOther = !!lead && !isOwner && lead.assigned_to !== user.id;

  const checks =
    b.status === "weak" || b.status === "ok"
      ? [
          { ok: !!b.https, label: b.https ? "Seguro (HTTPS)" : "Sem HTTPS (“Não seguro”)" },
          {
            ok: b.pagespeed_score !== null ? b.pagespeed_score >= 50 : (b.load_ms ?? 0) <= 3000,
            label:
              b.pagespeed_score !== null
                ? `PageSpeed no celular: ${b.pagespeed_score}/100`
                : b.load_ms !== null
                  ? `Respondeu em ${(b.load_ms / 1000).toFixed(1).replace(".", ",")} s`
                  : "Velocidade desconhecida",
          },
          { ok: !!b.mobile_friendly, label: b.mobile_friendly ? "Adaptado a celular" : "Não adaptado a celular" },
        ]
      : [];

  return (
    <>
      <Link href="/app/pesquisa" className="mb-4 inline-flex items-center gap-1 text-sm text-ink-500 hover:text-ink-800">
        <ChevronLeft className="h-4 w-4" /> Voltar
      </Link>

      <div className="mb-8">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">{b.name}</h1>
          {b.is_demo ? <DemoTag /> : null}
        </div>
        {!b.is_demo && !b.place_id.startsWith("osm:") && (
          <p className="mt-2 flex flex-wrap items-center gap-x-3 text-xs text-ink-400">
            <span>Contactos verificados {b.verified_at ? `em ${fmtDateTime(b.verified_at)}` : "pela última vez ao guardar a empresa"}</span>
            <ReverifyButton businessId={b.id} label="Verificar agora" />
          </p>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-ink-600">
          {b.category && <span>{b.category}</span>}
          <Stars rating={b.rating} count={Number(b.review_count)} />
          {b.address && <span className="inline-flex items-center gap-1.5"><MapPin className="h-4 w-4 text-ink-400" />{b.address}</span>}
          {b.phone && <a href={`tel:${b.phone.replace(/\s/g, "")}`} className="inline-flex items-center gap-1.5 hover:text-ink-900"><Phone className="h-4 w-4 text-ink-400" />{b.phone}</a>}
          {b.website && (
            <a href={b.website} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 hover:text-ink-900">
              <Globe className="h-4 w-4 text-ink-400" />
              {b.website.replace(/^https?:\/\/(www\.)?/, "").slice(0, 40)}
            </a>
          )}
          {b.maps_url && (
            <a href={b.maps_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-signal-600 hover:underline">
              Google Maps <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_420px]">
        <div className="space-y-6">
          {/* Pontuação */}
          <section className="card p-5 md:p-6">
            <h2 className="font-semibold">Pontuação de oportunidade</h2>
            <div className="mt-4 flex flex-col items-center gap-6 sm:flex-row sm:items-start">
              <ScoreRing score={b.score ?? 0} />
              <ul className="w-full flex-1 divide-y divide-ink-100">
                {breakdown.map((it) => (
                  <li key={it.label} className="flex items-center gap-4 py-2.5 text-sm">
                    <span className={`w-10 shrink-0 text-right font-mono font-semibold ${it.points > 0 ? "text-signal-600" : "text-ink-300"}`}>
                      +{it.points}
                    </span>
                    <span className="text-ink-700">{it.label}</span>
                  </li>
                ))}
              </ul>
            </div>
          </section>

          {/* Diagnóstico */}
          <section className="card p-5 md:p-6">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-semibold">Diagnóstico</h2>
              {!b.is_demo && b.website && <RediagnoseButton businessId={b.id} withPagespeed={!!psiKey} />}
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <DiagBadge status={b.status} platform={b.social_platform} />
              <span className="text-sm text-ink-500">{b.status ? explain(b.status, b.social_platform) : ""}</span>
            </div>
            {checks.length > 0 && (
              <ul className="mt-5 grid gap-2 sm:grid-cols-3">
                {checks.map((c) => (
                  <li key={c.label} className={`flex items-center gap-2 rounded-xl px-3 py-2.5 text-sm ${c.ok ? "bg-signal-50 text-signal-700" : "bg-hot-50 text-hot-700"}`}>
                    {c.ok ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <XCircle className="h-4 w-4 shrink-0" />}
                    {c.label}
                  </li>
                ))}
              </ul>
            )}
            {issues.length > 0 && (
              <ul className="mt-4 space-y-1.5 text-sm text-ink-600">
                {issues.map((i) => (
                  <li key={i} className="flex gap-2"><CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-warm-500" />{i}</li>
                ))}
              </ul>
            )}
            {b.checked_at && <p className="mt-4 text-xs text-ink-400">Analisado em {fmtDateTime(b.checked_at)}</p>}
          </section>

          {/* Histórico */}
          {(interactions.length > 0 || messages.length > 0) && (
            <section className="card p-5 md:p-6">
              <h2 className="font-semibold">Histórico</h2>
              <ol className="mt-4 space-y-4 border-l border-ink-100 pl-5">
                {interactions.map((i) => (
                  <li key={i.id} className="relative">
                    <span className={`absolute -left-[25px] top-1.5 h-2 w-2 rounded-full ${i.type === "stage" ? "bg-signal-500" : i.type === "message" ? "bg-ink-900" : "bg-ink-300"}`} />
                    <p className="whitespace-pre-line text-sm text-ink-800">{i.content}</p>
                    <p className="mt-0.5 text-xs text-ink-400">{i.user_name} · {fmtDateTime(i.created_at)}</p>
                  </li>
                ))}
                {interactions.length === 0 &&
                  messages.map((m) => (
                    <li key={m.id} className="relative">
                      <span className="absolute -left-[25px] top-1.5 h-2 w-2 rounded-full bg-ink-300" />
                      <p className="text-sm text-ink-800">Rascunho {m.channel === "whatsapp" ? "WhatsApp" : "email"} {m.ai ? "gerado pela IA" : "(modelo padrão)"}</p>
                      <p className="mt-0.5 text-xs text-ink-400">{m.user_name} · {fmtDateTime(m.created_at)}</p>
                    </li>
                  ))}
              </ol>
            </section>
          )}
        </div>

        <div className="space-y-6">
          {lockedByOther ? (
            <section className="card p-5 text-sm text-ink-600 md:p-6">
              Esta empresa já está a ser trabalhada por outro membro da equipa. Fale com o dono se precisar de a assumir.
            </section>
          ) : (
            <>
              <MessageComposer
                businessId={b.id}
                whatsapp={b.phone && isMobile(b.phone) ? whatsappNumber(b.phone) : null}
                defaultLocale={b.country === "BR" ? "pt-BR" : b.country === "PT" ? "pt-PT" : locale}
                aiEnabled={!!aiKey}
                initial={
                  lastMsg
                    ? { channel: lastMsg.channel as "whatsapp" | "email", locale: lastMsg.locale as "pt-PT" | "pt-BR", subject: lastMsg.subject, content: lastMsg.content }
                    : null
                }
              />
              <LeadPanel businessId={b.id} lead={lead ?? null} isOwner={isOwner} team={team} />
            </>
          )}
        </div>
      </div>
    </>
  );
}

function explain(status: keyof typeof DIAG_LABEL, platform: string | null) {
  switch (status) {
    case "none":
      return "Não aparece nenhum website associado à empresa no Google.";
    case "social":
      return `A única presença online é ${platform ?? "uma rede social"}: quem pesquisa no Google não encontra um site.`;
    case "weak":
      return "Tem site, mas com problemas que afastam clientes.";
    case "error":
      return "O site está registado no Google mas não abre.";
    case "ok":
      return "O site cumpre o básico. Oportunidade menor (redesign, SEO).";
  }
}
