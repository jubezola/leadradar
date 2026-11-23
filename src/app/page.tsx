import Link from "next/link";
import { ArrowRight, Search, Stethoscope, Gauge, MessageCircle, KanbanSquare, Sparkles, CreditCard, Check } from "lucide-react";
import { Logo } from "@/components/Logo";
import { getCurrentUser } from "@/lib/auth";

const STEPS = [
  {
    icon: Search,
    title: "Pesquisa",
    text: "Escolha o país, um nicho e uma cidade (ex.: Esteticista em Lisboa ou Academia em Campinas). O LeadRadar encontra as empresas através do Google.",
  },
  {
    icon: Stethoscope,
    title: "Diagnóstico",
    text: "Verifica se cada empresa tem site e, se tiver, se é seguro, rápido e adaptado a celular. Também deteta quem só usa Facebook ou Instagram.",
  },
  {
    icon: Gauge,
    title: "Pontuação 0–100",
    text: "Empresas com boas avaliações e sem site ficam no topo: têm clientes, mas estão a perder vendas online. Cada nota vem explicada.",
  },
  {
    icon: MessageCircle,
    title: "Abordagem com IA",
    text: "A IA escreve uma mensagem curta e personalizada com um dado real da empresa, pronta a enviar por WhatsApp ou email.",
  },
  {
    icon: KanbanSquare,
    title: "Acompanhamento",
    text: "Um painel regista cada contacto até ao fecho: contactado, respondeu, reunião, proposta, ganho.",
  },
];

export default async function Home() {
  const user = await getCurrentUser();

  return (
    <div className="bg-white">
      {/* HERO */}
      <section className="relative overflow-hidden bg-ink-950 text-white">
        <div className="pointer-events-none absolute inset-0 opacity-[0.07] [background-image:linear-gradient(#fff_1px,transparent_1px),linear-gradient(90deg,#fff_1px,transparent_1px)] [background-size:44px_44px]" />
        <header className="relative mx-auto flex max-w-6xl items-center justify-between px-5 py-5">
          <Logo dark />
          <nav className="flex items-center gap-2">
            <Link href={user ? "/app" : "/login"} className="btn border border-white/15 bg-white/5 text-white hover:bg-white/10">
              {user ? "Abrir painel" : "Entrar"} <ArrowRight className="h-4 w-4" />
            </Link>
          </nav>
        </header>

        <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-5 pb-20 pt-10 md:grid-cols-[1.1fr_0.9fr] md:pb-28 md:pt-16">
          <div>
            <p className="mb-5 inline-flex items-center gap-2 rounded-full border border-signal-400/30 bg-signal-400/10 px-3 py-1 text-xs font-medium text-signal-300">
              <span className="h-1.5 w-1.5 rounded-full bg-signal-400" /> Para freelancers e agências web · Portugal e Brasil
            </p>
            <h1 className="text-4xl font-semibold leading-[1.05] tracking-tight md:text-6xl">
              Encontre as empresas que <span className="text-signal-400">precisam de um site</span>, antes da concorrência.
            </h1>
            <p className="mt-6 max-w-xl text-lg leading-relaxed text-ink-300">
              O LeadRadar encontra empresas sem website (ou com um website fraco) e entrega-lhe tudo o que precisa para lhes
              produzir e vender um site: diagnóstico, pontuação e uma mensagem pronta a enviar.
            </p>
            <div className="mt-9 flex flex-wrap gap-3">
              <Link href={user ? "/app/pesquisa" : "/login"} className="btn-signal px-5 py-3 text-base">
                Começar a prospetar <ArrowRight className="h-4 w-4" />
              </Link>
              <a href="#como-funciona" className="btn border border-white/15 px-5 py-3 text-base text-white hover:bg-white/5">
                Como funciona
              </a>
            </div>
          </div>

          <RadarPreview />
        </div>
      </section>

      {/* COMO FUNCIONA */}
      <section id="como-funciona" className="mx-auto max-w-6xl px-5 py-20 md:py-28">
        <div className="max-w-2xl">
          <p className="text-sm font-semibold uppercase tracking-wider text-signal-600">Como funciona</p>
          <h2 className="mt-3 text-3xl font-semibold tracking-tight md:text-4xl">Da pesquisa ao contrato, em cinco passos.</h2>
        </div>
        <ol className="mt-12 grid gap-4 md:grid-cols-5">
          {STEPS.map((s, i) => (
            <li key={s.title} className="card relative p-5">
              <span className="font-mono text-xs text-ink-400">0{i + 1}</span>
              <s.icon className="mt-3 h-6 w-6 text-signal-600" />
              <h3 className="mt-4 font-semibold">{s.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-ink-500">{s.text}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* EXEMPLO */}
      <section className="bg-ink-50">
        <div className="mx-auto grid max-w-6xl gap-10 px-5 py-20 md:grid-cols-2 md:py-28">
          <div>
            <p className="text-sm font-semibold uppercase tracking-wider text-signal-600">Pontuação explicada</p>
            <h2 className="mt-3 text-3xl font-semibold tracking-tight">Sabe sempre porque é que um lead vale a pena.</h2>
            <p className="mt-4 leading-relaxed text-ink-500">
              Nada de caixas negras. Cada nota mostra os fatores que a compõem, para decidir em segundos quem contactar primeiro.
            </p>
            <div className="card mt-8 p-5">
              <div className="flex items-center justify-between">
                <div>
                  <p className="font-semibold">Studio Marta Ribeiro</p>
                  <p className="text-sm text-ink-500">Esteticista · Lisboa</p>
                </div>
                <span className="rounded-lg bg-signal-500 px-2.5 py-1 font-mono text-lg font-semibold text-white">91</span>
              </div>
              <ul className="mt-5 space-y-2 text-sm">
                {[
                  ["+40", "Só tem Instagram, sem site próprio"],
                  ["+25", "Avaliação excelente (4,8)"],
                  ["+16", "126 avaliações: tem clientes reais"],
                  ["+10", "Telemóvel disponível (WhatsApp)"],
                ].map(([p, l]) => (
                  <li key={l} className="flex items-center gap-3">
                    <span className="w-10 font-mono font-semibold text-signal-600">{p}</span>
                    <span className="text-ink-700">{l}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <div>
            <p className="text-sm font-semibold uppercase tracking-wider text-signal-600">Abordagem com IA</p>
            <h2 className="mt-3 text-3xl font-semibold tracking-tight">Mensagens que não parecem spam.</h2>
            <p className="mt-4 leading-relaxed text-ink-500">
              A IA usa um dado real da empresa e explica o problema em linguagem de cliente. Em português de Portugal ou do Brasil.
            </p>
            <div className="mt-8 rounded-2xl bg-[#e7ddd3] p-5">
              <div className="ml-auto max-w-[88%] rounded-2xl rounded-tr-sm bg-[#d9fdd3] p-4 text-[15px] leading-relaxed text-ink-900 shadow-sm">
                Olá! Sou o Guilherme. Reparei que divulgam os tratamentos só pelo Instagram. Quem pesquisa ‘esteticista em
                Lisboa’ no Google não vos encontra e acaba por marcar noutro sítio. Posso mostrar-vos uma ideia de como ficaria?
                <span className="mt-1 block text-right text-[11px] text-ink-500">10:42 ✓✓</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* EM BREVE */}
      <section className="mx-auto max-w-6xl px-5 py-20 md:py-28">
        <p className="text-sm font-semibold uppercase tracking-wider text-signal-600">Novidades</p>
        <h2 className="mt-3 text-3xl font-semibold tracking-tight">Há mais a caminho.</h2>
        <div className="mt-10 grid gap-4 md:grid-cols-2">
          <div className="card p-6">
            <Sparkles className="h-6 w-6 text-signal-600" />
            <h3 className="mt-4 text-lg font-semibold">Prévia automática do site</h3>
            <p className="mt-2 leading-relaxed text-ink-500">
              Uma maqueta do site de cada empresa, gerada com o nome, os serviços e as avaliações, para chegar com o produto já
              feito e não só com uma proposta.
            </p>
          </div>
        </div>
      </section>

      <footer className="border-t border-ink-100">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-4 px-5 py-8 text-sm text-ink-500 sm:flex-row sm:items-center">
          <Logo />
          <p>© {new Date().getFullYear()} LeadRadar</p>
        </div>
      </footer>
    </div>
  );
}

function RadarPreview() {
  const blips = [
    { x: 64, y: 30, c: "text-signal-400" },
    { x: 30, y: 58, c: "text-warm-500" },
    { x: 72, y: 66, c: "text-signal-400" },
    { x: 46, y: 24, c: "text-ink-400" },
  ];
  return (
    <div className="relative mx-auto aspect-square w-full max-w-[420px]">
      <div className="absolute inset-0 rounded-full border border-signal-400/20" />
      <div className="absolute inset-[16%] rounded-full border border-signal-400/20" />
      <div className="absolute inset-[33%] rounded-full border border-signal-400/25" />
      <div className="absolute left-1/2 top-0 h-full w-px bg-signal-400/10" />
      <div className="absolute left-0 top-1/2 h-px w-full bg-signal-400/10" />
      <div className="radar-sweep absolute inset-0 rounded-full [background:conic-gradient(from_0deg,rgba(61,212,146,0.35),transparent_22%)]" />
      {blips.map((b, i) => (
        <span
          key={i}
          className={`blip absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-current ${b.c}`}
          style={{ left: `${b.x}%`, top: `${b.y}%`, animationDelay: `${i * 0.6}s` }}
        />
      ))}
      <div className="absolute -bottom-2 left-0 right-0 mx-auto w-[86%] rounded-2xl border border-white/10 bg-ink-900/90 p-4 backdrop-blur md:-left-8 md:right-auto">
        <div className="flex items-center justify-between text-sm">
          <span className="font-medium">Esteticista · Lisboa</span>
          <span className="font-mono text-xs text-ink-400">24 empresas</span>
        </div>
        <div className="mt-3 space-y-2 text-sm">
          {[
            ["Studio Marta Ribeiro", "Só Instagram", 91],
            ["Essência Estética", "Sem site", 84],
            ["Espaço Lumina", "Site fraco", 61],
          ].map(([n, s, p]) => (
            <div key={n as string} className="flex items-center justify-between gap-3">
              <span className="truncate text-ink-200">{n}</span>
              <span className="flex shrink-0 items-center gap-2">
                <span className="text-xs text-ink-400">{s}</span>
                <span className={`rounded-md px-1.5 font-mono text-xs font-semibold ${Number(p) >= 70 ? "bg-signal-500 text-white" : "bg-warm-100 text-warm-700"}`}>
                  {p}
                </span>
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
