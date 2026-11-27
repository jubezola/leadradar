"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Ban, Check, Clock, Copy, Loader2, MapPin, MessageCircle, Phone, RotateCcw, Search, Settings2, Sparkles, Star, X, Zap,
} from "lucide-react";
import {
  funnelAiRewrite, funnelCancel, funnelLeadAction, funnelLeads, funnelSaveSettings, funnelStart, funnelState, funnelTick,
} from "@/app/funnel-actions";
import type { PublicLead } from "@/lib/funnel";

// ---------- tipos ----------
type Settings = { limite_diario: number; dias_followup: number; assinatura: string };
type Boot = {
  user: { id: number; name: string; role: "owner" | "employee" };
  team: { id: number; name: string }[];
  settings: Settings;
  temporario: boolean;
  googleKey: boolean;
  aiKey: boolean;
};
type Counts = {
  encontradas: number; escritas: number; enviadas: number; respostas: number; reunioes: number; interessados: number;
  por_escrever: number; falhas_escrita: number; fila_envio: number; followups: number; taxa: number | null;
};
type Campaign = {
  id: number; niche: string; city: string; country: "PT" | "BR"; estado: "a_correr" | "concluida" | "cancelada" | "erro"; criada_por: number; autor: string;
  ignoradas: number; invalidas: number; com_site: number; processadas: number; total: number | null; obtida: boolean; erro: string | null;
};
type State = { counts: Counts; campanha: Campaign | null; envios_hoje: number; limite_diario: number; campanhas: Campaign[] };
type Lead = PublicLead;
type StepState = "idle" | "active" | "done" | "error";
type Res<T> = { ok: true; data: T } | { ok: false; error: string; status: number };

const STEPS = [
  { id: "encontrada", label: "Encontradas", sub: "empresas sem site", key: "encontradas" },
  { id: "escrita", label: "Escritas", sub: "uma mensagem por empresa", key: "escritas" },
  { id: "enviada", label: "Enviadas", sub: "WhatsApp ou chamada", key: "enviadas" },
  { id: "respondida", label: "Respostas", sub: "taxa de resposta", key: "respostas" },
] as const;
const STAGE_LABEL: Record<string, string> = { encontrada: "Por escrever", escrita: "Escrita", enviada: "Enviada", respondida: "Respondida" };
const RES_LABEL: Record<string, string> = { interessado: "Interessado", reuniao: "Reunião marcada", sem_interesse: "Sem interesse" };
const NICHES = ["Qualquer", "Esteticista", "Cabeleireiro", "Barbearia", "Restaurante", "Café", "Dentista", "Fisioterapia", "Ginásio", "Oficina", "Canalizador", "Eletricista", "Advogado", "Contabilista", "Imobiliária", "Veterinário"];
const PAGE = 50;

const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "—");
const newKey = () => (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36)).replace(/[^A-Za-z0-9_-]/g, "");

function useReducedMotion() {
  const [r, setR] = useState(false);
  useEffect(() => {
    const m = window.matchMedia("(prefers-reduced-motion: reduce)");
    setR(m.matches);
    const on = () => setR(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return r;
}

/** Número que sobe em ~500 ms (ease-out). Desliga-se com prefers-reduced-motion. */
function CountUp({ value, reduced }: { value: number; reduced: boolean }) {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    if (reduced || from.current === value) { from.current = value; setShown(value); return; }
    const start = from.current, t0 = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const k = Math.min(1, (t - t0) / 500), e = 1 - (1 - k) ** 3;
      setShown(Math.round(start + (value - start) * e));
      if (k < 1) raf = requestAnimationFrame(tick); else from.current = value;
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); from.current = value; };
  }, [value, reduced]);
  return <span data-count-value={value}>{shown}</span>;
}

// ---------- toasts ----------
type Toast = { id: number; text: string; bad?: boolean; undo?: () => Promise<void> };
function useToasts() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((t: Omit<Toast, "id">) => {
    const id = Date.now() + Math.random();
    setToasts((xs) => [...xs.slice(-2), { ...t, id }]);
    setTimeout(() => setToasts((xs) => xs.filter((x) => x.id !== id)), 5000);
  }, []);
  const drop = (id: number) => setToasts((xs) => xs.filter((x) => x.id !== id));
  return { toasts, push, drop };
}

function Toasts({ toasts, drop, push }: ReturnType<typeof useToasts>) {
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-[10000] flex flex-col items-center gap-2 px-4" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`pointer-events-auto flex w-full max-w-md items-center gap-3 rounded-xl border bg-ink-900 px-4 py-2.5 text-sm text-white shadow-2xl ${t.bad ? "border-hot-500/60" : "border-white/10"}`}>
          <span className="flex-1">{t.text}</span>
          {t.undo && (
            <button
              type="button"
              className="min-h-11 rounded-lg px-3 font-medium text-signal-300 hover:bg-white/10"
              onClick={async () => { drop(t.id); try { await t.undo!(); push({ text: "Anulado." }); } catch (e) { push({ text: (e as Error).message, bad: true }); } }}
            >
              Anular
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

async function copyText(text: string) {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

// =====================================================================
export function FunnelApp({ boot }: { boot: Boot }) {
  const owner = boot.user.role === "owner";
  const reduced = useReducedMotion();
  const toast = useToasts();
  const [settings, setSettings] = useState(boot.settings);
  const [st, setSt] = useState<State | null>(null);
  const [scope, setScope] = useState({ campanha: "ultima", pessoa: "" });
  const [filters, setFilters] = useState({ etapa: "", so_etapa: "", tipo: "", resultado: "", nome: "", followup: "" });
  const [leads, setLeads] = useState<Lead[] | null>(null);
  const [total, setTotal] = useState(0);
  const [loadingList, setLoadingList] = useState(true);
  const [form, setForm] = useState({ niche: "Esteticista", city: "Lisboa", country: "PT", depth: "normal" });
  const [starting, setStarting] = useState(false);
  const [announce, setAnnounce] = useState("");
  const [sprintOpen, setSprintOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const startKey = useRef<string | null>(null);
  const prevSteps = useRef<Record<string, StepState> | null>(null);
  const dirty = useRef(new Set<number>());

  const pushToast = toast.push;
  const fail = useCallback((e: { error: string; status?: number }) => pushToast({ text: e.error, bad: true }), [pushToast]);

  useEffect(() => {
    try { const s = JSON.parse(localStorage.getItem("funil:form") || "null"); if (s?.niche && s?.city) setForm((f) => ({ ...f, ...s })); } catch {}
  }, []);

  const running = useMemo(() => st?.campanhas.find((c) => c.estado === "a_correr" && c.criada_por === boot.user.id) ?? null, [st, boot.user.id]);

  // ---------- dados ----------
  const reqSeq = useRef(0);
  const loadLeads = useCallback(async (opts: { reset?: boolean; keep?: number } = {}) => {
    const seq = ++reqSeq.current;
    if (opts.reset) setLoadingList(true);
    const r = await funnelLeads({ ...scope, ...filters, limite: String(Math.min(100, Math.max(PAGE, opts.keep ?? PAGE))), pagina: "0" });
    if (seq !== reqSeq.current) return;
    setLoadingList(false);
    if (!r.ok) return fail(r);
    setTotal(r.data.total);
    setLeads((prev) => {
      // Não substitui cartões com edição por guardar.
      if (!prev || !dirty.current.size) return r.data.leads;
      return r.data.leads.map((l) => (dirty.current.has(l.id) ? prev.find((p) => p.id === l.id) ?? l : l));
    });
  }, [scope, filters, fail]);

  const loadMore = async () => {
    const r = await funnelLeads({ ...scope, ...filters, limite: String(PAGE), pagina: String(Math.floor((leads?.length ?? 0) / PAGE)) });
    if (!r.ok) return fail(r);
    setTotal(r.data.total);
    setLeads((prev) => [...(prev ?? []), ...r.data.leads.filter((l) => !prev?.some((p) => p.id === l.id))]);
  };

  const refresh = useCallback(async () => {
    const r = await funnelState(scope);
    if (!r.ok) return fail(r);
    setSt(r.data as State);
    return r.data as State;
  }, [scope, fail]);

  // Estado inicial e quando muda o âmbito / filtros.
  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => { loadLeads({ reset: true }); }, [loadLeads]);

  // ---------- condutor: a pesquisa e a escrita avançam por passos curtos pedidos por este separador ----------
  const driving = useRef(false);
  const lastSig = useRef("");
  const drive = useCallback(async () => {
    if (driving.current) return;
    driving.current = true;
    let errors = 0;
    try {
      for (;;) {
        const s = await refresh();
        if (!s) break;
        const mine = s.campanhas.find((c) => c.estado === "a_correr" && c.criada_por === boot.user.id) ?? null;
        if (!mine && !s.counts.por_escrever) break;
        const r = await funnelTick(mine ? mine.id : null);
        if (!r.ok) { if (++errors >= 4) { fail(r); break; } await new Promise((res) => setTimeout(res, 800 * errors)); continue; }
        errors = 0;
        const sig = JSON.stringify(s.counts);
        if (sig !== lastSig.current) { lastSig.current = sig; loadLeads({ keep: leads?.length }); }
        await new Promise((res) => setTimeout(res, 250));
      }
    } finally {
      driving.current = false;
      const s = await refresh();
      if (s) loadLeads({ keep: leads?.length });
    }
  }, [refresh, boot.user.id, fail, loadLeads, leads?.length]);

  useEffect(() => {
    if (st && (running || st.counts.por_escrever > 0)) drive();
  }, [st, running, drive]);

  // Atualização leve quando nada corre (outros membros, outro separador).
  useEffect(() => {
    const t = setInterval(() => { if (!document.hidden && !driving.current) refresh(); }, 15000);
    const vis = () => { if (!document.hidden) refresh(); };
    document.addEventListener("visibilitychange", vis);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", vis); };
  }, [refresh]);

  // ---------- passos ----------
  const steps = useMemo<Record<string, StepState>>(() => {
    if (!st) return { encontrada: "idle", escrita: "idle", enviada: "idle", respondida: "idle" };
    const c = st.counts, camp = st.campanha, isRunning = camp?.estado === "a_correr";
    const s: Record<string, StepState> = {};
    s.encontrada = isRunning ? "active" : camp?.estado === "erro" ? "error" : c.encontradas > 0 ? "done" : "idle";
    s.escrita = c.falhas_escrita > 0 ? "error" : c.por_escrever > 0 || (isRunning && c.escritas > 0) ? "active" : c.escritas > 0 ? "done" : "idle";
    s.enviada = c.fila_envio > 0 ? (c.enviadas > 0 || s.escrita === "done" ? "active" : "idle") : c.enviadas > 0 ? "done" : "idle";
    s.respondida = c.enviadas === 0 ? "idle" : c.respostas >= c.enviadas ? "done" : c.respostas > 0 || s.enviada === "done" ? "active" : "idle";
    return s;
  }, [st]);

  useEffect(() => {
    const prev = prevSteps.current;
    prevSteps.current = steps;
    if (!prev || !st) return;
    for (const step of STEPS) {
      if (prev[step.id] !== "done" && steps[step.id] === "done" && prev[step.id] !== undefined) {
        const n = st.counts[step.key as keyof Counts];
        setAnnounce(`${step.label}: passo concluído (${n}).`);
      }
    }
  }, [steps, st]);

  const fill = useMemo(() => {
    let f = 0;
    STEPS.forEach((s, i) => { if (steps[s.id] === "done") f = Math.max(f, Math.min(i + 1, 3)); else if (steps[s.id] === "active") f = Math.max(f, i); });
    return f / 3;
  }, [steps]);

  // ---------- ações ----------
  const start = async (params?: Partial<typeof form>) => {
    if (starting) return;
    setStarting(true);
    startKey.current ??= newKey();
    const body = { ...form, ...params, requestKey: startKey.current };
    try { localStorage.setItem("funil:form", JSON.stringify({ niche: body.niche, city: body.city, country: body.country, depth: body.depth })); } catch {}
    const r = await funnelStart(body);
    setStarting(false);
    if (!r.ok) { if (r.status !== 0) startKey.current = null; return fail(r); }
    startKey.current = null;
    if (r.data.existente) toast.push({ text: "Já tens uma pesquisa a correr." });
    setFilters((f) => ({ ...f, etapa: "" }));
    setScope((s) => ({ ...s, campanha: "ultima" }));
    await refresh();
    drive();
  };

  const cancel = async () => {
    if (!running) return;
    const r = await funnelCancel(running.id);
    if (!r.ok) return fail(r);
    toast.push({ text: "Pesquisa cancelada. Os leads encontrados ficaram guardados." });
    refresh();
  };

  const act = useCallback(async (id: number, action: string, body: Record<string, unknown> = {}): Promise<Lead | null> => {
    const r = await funnelLeadAction(id, action, body);
    if (!r.ok) { fail(r); return null; }
    dirty.current.delete(id);
    setLeads((xs) => xs?.map((l) => (l.id === id ? r.data : l)) ?? xs);
    refresh();
    return r.data;
  }, [fail, refresh]);

  const undo = (id: number, what = "stage") => async () => {
    const r = await funnelLeadAction(id, "undo", { what });
    if (!r.ok) throw new Error(r.error);
    setLeads((xs) => xs?.map((l) => (l.id === id ? r.data : l)) ?? xs);
    refresh();
  };

  const retryAllWrites = async () => {
    const r = await funnelLeads({ ...scope, falha: "1", limite: "100" });
    if (!r.ok) return fail(r);
    for (const l of r.data.leads) await funnelLeadAction(l.id, "retry");
    toast.push({ text: `${r.data.leads.length} a tentar de novo.` });
    await refresh();
    drive();
  };

  const toggleStep = (id: string) => {
    setFilters((f) => ({ ...f, etapa: f.etapa === id ? "" : id, so_etapa: "", followup: "" }));
  };

  const c = st?.counts;
  const camp = st?.campanha;
  const used = st?.envios_hoje ?? 0, lim = st?.limite_diario ?? settings.limite_diario;

  return (
    <div className="space-y-6">
      {boot.temporario && (
        <p className="rounded-xl bg-warm-50 px-4 py-3 text-sm text-warm-700 ring-1 ring-inset ring-warm-100">
          Base de dados temporária: os leads podem perder-se quando o servidor reinicia. Liga uma base Turso ao projeto na Vercel (Storage → Turso) para os guardar.
        </p>
      )}

      <div className="grid gap-6 xl:grid-cols-[420px_minmax(0,1fr)] xl:items-start">
        {/* ================= cartão do funil ================= */}
        <section
          aria-labelledby="funilTitle"
          className={`rounded-2xl border bg-ink-950 p-5 text-white transition-[box-shadow,border-color] duration-700 md:p-6 xl:sticky xl:top-6 ${running ? "border-signal-500/50 shadow-[0_0_0_1px_rgb(23_184_119/0.15),0_0_48px_-8px_rgb(23_184_119/0.45)]" : "border-white/10"}`}
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <h1 id="funilTitle" className="text-xs font-semibold uppercase tracking-[0.2em] text-ink-300">Funil de prospeção</h1>
              <p className="mt-1.5 text-sm text-ink-400">
                {camp ? `${camp.niche} · ${camp.city} (${camp.country})${owner && camp.autor ? ` · ${camp.autor}` : ""}` : scope.campanha === "todas" ? "Todas as campanhas" : "Escolhe o nicho e a cidade e começa."}
              </p>
            </div>
            <span className={`shrink-0 rounded-full border px-2.5 py-1 text-xs tabular-nums ${used >= lim ? "border-hot-500/60 text-hot-100" : used >= lim * 0.8 ? "border-warm-500/60 text-warm-100" : "border-white/15 text-ink-300"}`} title="Envios hoje / limite diário">
              {used}/{lim} hoje
            </span>
          </div>

          <form
            className="mt-5 grid grid-cols-2 gap-2"
            onSubmit={(e) => { e.preventDefault(); start(); }}
            aria-label="Parâmetros da pesquisa"
          >
            <label className="col-span-2 flex min-h-11 items-center gap-2 rounded-full border border-white/10 bg-white/5 px-4 focus-within:border-signal-400 sm:col-span-1">
              <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-400">Nicho</span>
              <input list="funil-nichos" value={form.niche} onChange={(e) => setForm({ ...form, niche: e.target.value })} maxLength={80} required className="min-w-0 flex-1 bg-transparent py-2 text-sm font-medium outline-none" />
              <datalist id="funil-nichos">{NICHES.map((n) => <option key={n} value={n} />)}</datalist>
            </label>
            <label className="col-span-2 flex min-h-11 items-center gap-2 rounded-full border border-white/10 bg-white/5 px-4 focus-within:border-signal-400 sm:col-span-1">
              <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-400">Cidade</span>
              <input value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} maxLength={80} required className="min-w-0 flex-1 bg-transparent py-2 text-sm font-medium outline-none" />
            </label>
            <label className="flex min-h-11 items-center gap-2 rounded-full border border-white/10 bg-white/5 px-4 focus-within:border-signal-400">
              <span className="sr-only">País</span>
              <select value={form.country} onChange={(e) => setForm({ ...form, country: e.target.value })} className="w-full bg-transparent py-2 text-sm font-medium outline-none [&>option]:text-ink-900">
                <option value="PT">Portugal</option>
                <option value="BR">Brasil</option>
              </select>
            </label>
            <label className="flex min-h-11 items-center gap-2 rounded-full border border-white/10 bg-white/5 px-4 focus-within:border-signal-400" title="Normal gasta até 3 pedidos à Google; Máxima até 120.">
              <span className="sr-only">Profundidade da pesquisa</span>
              <select value={form.depth} onChange={(e) => setForm({ ...form, depth: e.target.value })} className="w-full bg-transparent py-2 text-sm font-medium outline-none [&>option]:text-ink-900">
                <option value="normal">Rápida</option>
                <option value="alargada">Alargada</option>
                <option value="maxima">Máxima</option>
              </select>
            </label>
            <div className="col-span-2 mt-1 flex items-center gap-2">
              <button
                type="submit"
                disabled={starting || !!running}
                className={`flex min-h-12 flex-1 items-center justify-center gap-2 rounded-full px-5 font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal-400 disabled:cursor-progress ${running ? "border border-signal-400 text-signal-300" : "bg-signal-500 text-white hover:bg-signal-400"}`}
              >
                {running || starting ? <span className={`h-2 w-2 rounded-full bg-current ${reduced ? "" : "animate-pulse"}`} aria-hidden /> : <Search className="h-4 w-4" aria-hidden />}
                {running ? "A procurar…" : starting ? "A começar…" : st?.campanhas.some((x) => x.criada_por === boot.user.id) ? "Nova pesquisa" : "Começar"}
              </button>
              {running && (
                <button type="button" onClick={cancel} className="min-h-12 rounded-full border border-white/15 px-4 text-sm text-ink-200 hover:bg-white/5">
                  Cancelar
                </button>
              )}
            </div>
            {!boot.googleKey && (
              <p className="col-span-2 text-xs text-ink-400">Sem chave da Google: pesquisa no OpenStreetMap (grátis, sem avaliações).</p>
            )}
          </form>

          <div className="mt-5 flex flex-wrap gap-2 border-t border-white/10 pt-4">
            <label className="flex min-h-11 flex-1 items-center gap-2 rounded-full border border-white/10 bg-white/5 px-4">
              <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-400">Campanha</span>
              <select value={scope.campanha} onChange={(e) => setScope({ ...scope, campanha: e.target.value })} className="min-w-0 flex-1 bg-transparent py-2 text-sm font-medium outline-none [&>option]:text-ink-900">
                <option value="ultima">Última</option>
                <option value="todas">Todas</option>
                {st?.campanhas.map((x) => <option key={x.id} value={x.id}>#{x.id} · {x.niche} · {x.city}</option>)}
              </select>
            </label>
            {owner && boot.team.length > 1 && (
              <label className="flex min-h-11 items-center gap-2 rounded-full border border-white/10 bg-white/5 px-4">
                <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-400">Pessoa</span>
                <select value={scope.pessoa} onChange={(e) => setScope({ ...scope, pessoa: e.target.value })} className="bg-transparent py-2 text-sm font-medium outline-none [&>option]:text-ink-900">
                  <option value="">Equipa</option>
                  {boot.team.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              </label>
            )}
          </div>

          {/* timeline */}
          <ol className="relative mt-5" style={{ ["--fill" as string]: fill }}>
            <span aria-hidden className="absolute bottom-6 left-[15px] top-6 w-0.5 rounded bg-white/15" />
            <span aria-hidden className="absolute left-[15px] top-6 w-0.5 rounded bg-signal-400 transition-[height] duration-700 ease-out" style={{ height: `calc((100% - 48px) * ${fill})` }} />
            {STEPS.map((s, i) => {
              const state = steps[s.id];
              const n = c ? c[s.key as keyof Counts] as number : 0;
              const prevN = i === 0 || !c ? 0 : (c[STEPS[i - 1].key as keyof Counts] as number);
              return (
                <li key={s.id}>
                  {i > 0 && (
                    <p aria-hidden className="ml-[46px] h-5 px-3 text-xs tabular-nums text-ink-400">{prevN ? `↓ ${pct(n, prevN)}` : ""}</p>
                  )}
                  <div className="relative grid grid-cols-[32px_1fr] items-center gap-x-3.5">
                    <span
                      aria-hidden
                      className={`z-10 flex h-8 w-8 items-center justify-center rounded-full border-2 transition-colors ${
                        state === "done" ? "border-signal-400 bg-signal-400 text-ink-950"
                        : state === "active" ? `border-signal-400 bg-ink-950 ${reduced ? "" : "animate-[funil-ring_1.6s_ease-out_infinite]"}`
                        : state === "error" ? "border-hot-500 bg-hot-500/15 text-hot-500" : "border-white/20 bg-ink-950"}`}
                    >
                      {state === "done" && <Check className="h-4 w-4" strokeWidth={3} />}
                      {state === "active" && <span className="h-2.5 w-2.5 rounded-full bg-signal-400" />}
                      {state === "error" && <span className="text-sm font-bold">!</span>}
                    </span>
                    <button
                      type="button"
                      aria-pressed={filters.etapa === s.id}
                      onClick={() => toggleStep(s.id)}
                      className="flex min-h-16 items-center justify-between gap-3 rounded-xl border border-transparent px-3.5 py-3 text-left transition hover:bg-white/5 aria-pressed:border-signal-400/40 aria-pressed:bg-signal-500/10"
                    >
                      <span className="grid gap-0.5">
                        <span className="text-[13px] font-semibold uppercase tracking-[0.2em]">{s.label}</span>
                        <span className="text-[13px] text-ink-400">
                          {s.id === "respondida" ? `taxa de resposta ${c?.taxa == null ? "—" : `${Math.round(c.taxa * 100)}%`}` : s.sub}
                        </span>
                      </span>
                      <span className={`text-4xl font-semibold tracking-tight tabular-nums ${state === "idle" ? "text-ink-400" : ""}`}>
                        <CountUp value={n} reduced={reduced} />
                      </span>
                    </button>
                  </div>
                  <StepNote id={s.id} st={st} state={state} onRetrySearch={() => camp && start({ niche: camp.niche, city: camp.city, country: camp.country })} onRetryWrites={retryAllWrites} />
                </li>
              );
            })}
          </ol>
          <p className="sr-only" aria-live="polite">{announce}</p>

          <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-white/10 pt-4">
            <button type="button" disabled={!c?.fila_envio} onClick={() => setSprintOpen(true)} className="flex min-h-11 items-center gap-2 rounded-xl bg-signal-500 px-4 text-sm font-semibold text-white hover:bg-signal-400 disabled:opacity-40">
              <Zap className="h-4 w-4" /> Modo Sprint <span className="rounded-full bg-black/20 px-2 text-xs tabular-nums">{c?.fila_envio ?? 0}</span>
            </button>
            {!!c?.followups && (
              <button type="button" onClick={() => setFilters({ etapa: "", so_etapa: "enviada", tipo: "", resultado: "", nome: "", followup: "1" })} className="flex min-h-11 items-center gap-2 rounded-xl border border-white/15 px-4 text-sm text-warm-100 hover:bg-white/5">
                <Clock className="h-4 w-4" /> Follow-up <span className="tabular-nums">{c.followups}</span>
              </button>
            )}
            {owner && (
              <button type="button" onClick={() => setSettingsOpen(true)} className="ml-auto flex min-h-11 items-center gap-2 rounded-xl px-3 text-sm text-ink-300 hover:bg-white/5 hover:text-white" aria-label="Definições do funil">
                <Settings2 className="h-4 w-4" />
              </button>
            )}
            {!!c?.reunioes && <p className="basis-full text-sm font-medium text-signal-300">{c.reunioes} {c.reunioes === 1 ? "reunião marcada" : "reuniões marcadas"}</p>}
          </div>
        </section>

        {/* ================= lista de leads ================= */}
        <section aria-labelledby="leadsTitle">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 id="leadsTitle" className="text-xl font-semibold tracking-tight">Leads <span className="font-normal text-ink-400">{total ? `· ${total}` : ""}</span></h2>
            <div className="flex w-full flex-wrap gap-2 sm:w-auto">
              <label className="flex min-h-11 flex-1 items-center gap-2 rounded-xl border border-ink-200 bg-white px-3 focus-within:border-signal-500 sm:flex-none">
                <Search className="h-4 w-4 text-ink-400" aria-hidden />
                <span className="sr-only">Procurar por nome</span>
                <NameFilter onChange={(nome) => setFilters((f) => ({ ...f, nome }))} />
              </label>
              <select aria-label="Etapa" value={filters.so_etapa} onChange={(e) => setFilters((f) => ({ ...f, so_etapa: e.target.value, etapa: "", followup: "" }))} className="input min-h-11 w-auto flex-1 sm:flex-none">
                <option value="">Todas as etapas</option>
                <option value="encontrada">Por escrever</option>
                <option value="escrita">Por enviar</option>
                <option value="enviada">Enviadas sem resposta</option>
                <option value="respondida">Respondidas</option>
              </select>
              <select aria-label="Tipo de telefone" value={filters.tipo} onChange={(e) => setFilters((f) => ({ ...f, tipo: e.target.value }))} className="input min-h-11 w-auto flex-1 sm:flex-none">
                <option value="">Todos os telefones</option>
                <option value="movel">WhatsApp (móvel)</option>
                <option value="fixo">Fixo</option>
              </select>
              <select aria-label="Resultado" value={filters.resultado} onChange={(e) => setFilters((f) => ({ ...f, resultado: e.target.value }))} className="input min-h-11 w-auto flex-1 sm:flex-none">
                <option value="">Qualquer resultado</option>
                <option value="interessado">Interessado</option>
                <option value="reuniao">Reunião marcada</option>
                <option value="sem_interesse">Sem interesse</option>
              </select>
            </div>
          </div>

          <div className="grid gap-3" aria-busy={loadingList}>
            {loadingList && !leads?.length ? (
              [0, 1, 2].map((i) => <div key={i} className="h-44 animate-pulse rounded-2xl border border-ink-100 bg-white" />)
            ) : !leads?.length ? (
              <div className="grid justify-items-center gap-2 rounded-2xl border border-dashed border-ink-200 px-6 py-12 text-center">
                {running ? (
                  <><strong className="text-ink-900">A procurar empresas sem site…</strong><span className="text-sm text-ink-500">Os leads aparecem aqui assim que chegam.</span></>
                ) : !c?.encontradas ? (
                  <><strong className="text-ink-900">Ainda não há leads aqui.</strong><span className="text-sm text-ink-500">Escolhe um nicho e uma cidade e carrega em Começar.</span></>
                ) : (
                  <><strong className="text-ink-900">Nenhum lead com estes filtros.</strong>
                    <button type="button" className="btn-ghost min-h-11" onClick={() => setFilters({ etapa: "", so_etapa: "", tipo: "", resultado: "", nome: "", followup: "" })}>Limpar filtros</button></>
                )}
              </div>
            ) : (
              leads.map((l) => (
                <LeadCard key={l.id} lead={l} owner={owner} team={boot.team} aiKey={boot.aiKey} act={act} undo={undo} toast={toast.push}
                  onDirty={(d) => (d ? dirty.current.add(l.id) : dirty.current.delete(l.id))}
                  onReplace={(nl) => setLeads((xs) => xs?.map((x) => (x.id === nl.id ? nl : x)) ?? xs)} />
              ))
            )}
          </div>
          {!!leads && leads.length < total && (
            <div className="mt-4 flex justify-center"><button type="button" onClick={loadMore} className="btn-ghost min-h-11">Mostrar mais</button></div>
          )}
        </section>
      </div>

      {sprintOpen && (
        <Sprint scope={scope} close={() => { setSprintOpen(false); refresh(); loadLeads({ keep: leads?.length }); }} toast={toast.push} used={used} limit={lim} onSent={refresh} />
      )}
      {settingsOpen && (
        <SettingsDialog settings={settings} close={() => setSettingsOpen(false)} onSaved={(s) => { setSettings(s); refresh(); toast.push({ text: "Definições guardadas." }); }} />
      )}
      <Toasts {...toast} />
    </div>
  );
}

function NameFilter({ onChange }: { onChange: (v: string) => void }) {
  const [v, setV] = useState("");
  const cb = useRef(onChange);
  cb.current = onChange;
  const last = useRef("");
  useEffect(() => {
    const t = setTimeout(() => { const n = v.trim(); if (n !== last.current) { last.current = n; cb.current(n); } }, 250);
    return () => clearTimeout(t);
  }, [v]);
  return <input type="search" value={v} onChange={(e) => setV(e.target.value)} placeholder="Procurar nome" maxLength={80} className="min-w-0 flex-1 bg-transparent py-2 text-sm outline-none sm:w-40" />;
}

function StepNote({ id, st, state, onRetrySearch, onRetryWrites }: { id: string; st: State | null; state: StepState; onRetrySearch: () => void; onRetryWrites: () => void }) {
  if (!st) return null;
  const c = st.counts, camp = st.campanha;
  let body: React.ReactNode = null;
  if (id === "encontrada" && camp) {
    if (camp.estado === "erro") {
      body = <><span className="text-hot-100">{camp.erro || "A pesquisa falhou."}</span><button type="button" onClick={onRetrySearch} className="flex min-h-11 items-center gap-1.5 rounded-lg border border-hot-500/50 px-3 text-hot-100 hover:bg-hot-500/10"><RotateCcw className="h-3.5 w-3.5" />Tentar de novo</button></>;
    } else {
      const parts: string[] = [];
      if (camp.estado === "a_correr" && !camp.obtida) parts.push("A pesquisar no Google Maps…");
      if (camp.estado === "a_correr" && camp.obtida && camp.total) parts.push(`${camp.processadas}/${camp.total} analisadas`);
      if (camp.ignoradas) parts.push(`${camp.ignoradas} ignoradas (já contactadas ou excluídas)`);
      if (camp.com_site) parts.push(`${camp.com_site} já têm site`);
      if (camp.invalidas) parts.push(`${camp.invalidas} sem telefone válido`);
      if (camp.estado === "cancelada") parts.push("Pesquisa cancelada");
      body = parts.join(" · ");
    }
  }
  if (id === "escrita") {
    if (state === "error") body = <><span className="text-hot-100">{c.falhas_escrita} falharam.</span><button type="button" onClick={onRetryWrites} className="flex min-h-11 items-center gap-1.5 rounded-lg border border-hot-500/50 px-3 text-hot-100 hover:bg-hot-500/10"><RotateCcw className="h-3.5 w-3.5" />Tentar de novo</button></>;
    else if (c.por_escrever) body = `A escrever… faltam ${c.por_escrever}`;
  }
  if (id === "enviada" && c.fila_envio) body = `${c.fila_envio} prontas a enviar`;
  if (id === "respondida" && c.interessados) body = `${c.interessados} interessados`;
  if (!body) return null;
  return <p className="ml-[46px] flex flex-wrap items-center gap-2 px-3.5 pb-1 text-[13px] text-ink-400">{body}</p>;
}

// =====================================================================
function LeadCard({
  lead: l, owner, team, aiKey, act, undo, toast, onDirty, onReplace,
}: {
  lead: Lead; owner: boolean; team: { id: number; name: string }[]; aiKey: boolean;
  act: (id: number, action: string, body?: Record<string, unknown>) => Promise<Lead | null>;
  undo: (id: number, what?: string) => () => Promise<void>;
  toast: (t: Omit<Toast, "id">) => void; onDirty: (d: boolean) => void; onReplace: (l: Lead) => void;
}) {
  const [msg, setMsg] = useState(l.mensagem ?? "");
  const [note, setNote] = useState(l.nota ?? "");
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => { setMsg(l.mensagem ?? ""); }, [l.mensagem]);
  const dirty = msg.trim() !== (l.mensagem ?? "").trim();
  useEffect(() => { onDirty(dirty); }, [dirty]); // eslint-disable-line react-hooks/exhaustive-deps

  const blocked = l.excluida || l.invalido;
  const editable = (l.etapa === "encontrada" || l.etapa === "escrita") && !blocked;
  const run = async (key: string, fn: () => Promise<unknown>) => { setBusy(key); try { await fn(); } finally { setBusy(null); } };

  const badge = "inline-flex h-6 items-center gap-1 rounded-full px-2.5 text-xs font-medium ring-1 ring-inset";
  return (
    <article className={`card grid gap-3 p-4 md:p-5 ${l.etapa === "respondida" ? "opacity-90" : ""}`} style={{ contentVisibility: "auto", containIntrinsicSize: "auto 240px" }}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="break-words text-base font-semibold leading-snug">{l.nome}</h3>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-500">
            <span>{l.categoria}</span>
            {l.cidade && <span>{l.cidade}</span>}
            {l.avaliacao != null && <span className="inline-flex items-center gap-1"><Star className="h-3.5 w-3.5 fill-warm-500 text-warm-500" aria-hidden /><span className="tabular-nums">{l.avaliacao.toFixed(1).replace(".", ",")} ({l.n_avaliacoes})</span></span>}
            <span className="tabular-nums">{l.telefone}</span>
          </p>
        </div>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {l.tipo_tel === "movel"
          ? <span className={`${badge} bg-signal-50 text-signal-700 ring-signal-100`}><MessageCircle className="h-3 w-3" />WhatsApp</span>
          : <span className={`${badge} bg-ink-50 text-ink-600 ring-ink-200`}><Phone className="h-3 w-3" />Fixo</span>}
        {l.site_tipo === "so_redes" && <span className={`${badge} bg-warm-50 text-warm-700 ring-warm-100`}>Só redes sociais</span>}
        <span className={`${badge} bg-ink-900 text-white ring-ink-900`}>{STAGE_LABEL[l.etapa]}</span>
        {l.resultado && <span className={`${badge} ${l.resultado === "sem_interesse" ? "bg-hot-50 text-hot-700 ring-hot-100" : "bg-signal-50 text-signal-700 ring-signal-100"}`}>{RES_LABEL[l.resultado]}</span>}
        {l.followup && <span className={`${badge} bg-warm-50 text-warm-700 ring-warm-100`}><Clock className="h-3 w-3" />Follow-up</span>}
        {l.followup_em != null && <span className={`${badge} bg-ink-50 text-ink-500 ring-ink-200`}>Follow-up enviado</span>}
        {l.etapa === "escrita" && l.mensagem_origem && <span className={`${badge} bg-white text-ink-500 ring-ink-200`}>{l.mensagem_origem === "ia" ? "IA" : l.mensagem_origem}</span>}
        {l.excluida && l.resultado !== "sem_interesse" && <span className={`${badge} bg-hot-50 text-hot-700 ring-hot-100`}><Ban className="h-3 w-3" />Não contactar</span>}
        {l.invalido && <span className={`${badge} bg-hot-50 text-hot-700 ring-hot-100`}>Número inválido</span>}
        {owner && <span className={`${badge} bg-white text-ink-500 ring-ink-200`}>{l.atribuida_nome}</span>}
      </div>

      {l.etapa === "encontrada" && l.falha_escrita && (
        <p className="flex flex-wrap items-center gap-2 text-sm text-hot-700">
          Não foi possível escrever: {l.falha_escrita}
          <button type="button" className="btn-ghost min-h-11" disabled={!!busy} onClick={() => run("retry", () => act(l.id, "retry"))}><RotateCcw className="h-4 w-4" />Tentar de novo</button>
        </p>
      )}
      {l.etapa === "encontrada" && !l.falha_escrita && !blocked && <p className="text-sm text-ink-400">A escrever a mensagem…</p>}

      {l.mensagem && l.etapa !== "encontrada" && (
        <div>
          <textarea
            value={msg}
            readOnly={!editable}
            onChange={(e) => setMsg(e.target.value)}
            rows={5}
            maxLength={1000}
            aria-label={`Mensagem para ${l.nome}`}
            className={`input min-h-32 max-h-96 resize-y leading-relaxed [field-sizing:content] ${editable ? "" : "bg-ink-50 text-ink-600"}`}
          />
          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-400">
            <span className={`tabular-nums ${msg.length > 1000 || msg.trim().length < 20 ? "text-hot-700" : ""}`}>{msg.length} caracteres</span>
            {editable && (
              <span className="flex flex-wrap gap-1.5">
                <button type="button" className="btn-ghost min-h-11 py-1.5" disabled={!!busy} onClick={() => run("regen", async () => { if (await act(l.id, "regenerate")) toast({ text: "Nova versão gerada." }); })}>
                  {busy === "regen" ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />}Regenerar
                </button>
                <button
                  type="button"
                  className="btn-ghost min-h-11 py-1.5"
                  disabled={!!busy}
                  title={aiKey ? "Reescreve com a IA (1 pedido à Anthropic)" : "Sem chave da IA: usa o modelo padrão"}
                  onClick={() => run("ai", async () => {
                    const r = await funnelAiRewrite(l.id);
                    if (!r.ok) return toast({ text: r.error, bad: true });
                    onReplace(r.data.lead);
                    toast({ text: r.data.warning || "Mensagem reescrita com IA." , bad: !!r.data.warning });
                  })}
                >
                  {busy === "ai" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}Com IA
                </button>
                <button type="button" className="btn-primary min-h-11 py-1.5" disabled={!dirty || !!busy} onClick={() => run("save", async () => { if (await act(l.id, "edit", { mensagem: msg })) toast({ text: "Mensagem guardada." }); })}>
                  Guardar
                </button>
              </span>
            )}
          </div>
        </div>
      )}

      {l.guiao && l.etapa === "escrita" && !blocked && (
        <ol className="list-decimal space-y-1 rounded-xl bg-ink-50 py-3 pl-8 pr-4 text-sm text-ink-600" aria-label="Guião de chamada">
          {l.guiao.map((s) => <li key={s}>{s}</li>)}
        </ol>
      )}

      {!blocked && l.etapa === "escrita" && (
        <div className="flex flex-wrap gap-2">
          {l.tipo_tel === "movel" && l.wa ? (
            <>
              <a
                href={dirty ? undefined : l.wa}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => { if (dirty) { e.preventDefault(); toast({ text: "Guarda a mensagem editada antes de enviar.", bad: true }); } }}
                className="btn-signal min-h-11"
              >
                <MessageCircle className="h-4 w-4" />Abrir WhatsApp
              </a>
              <button type="button" className="btn-ghost min-h-11" onClick={async () => toast({ text: (await copyText(msg)) ? "Mensagem copiada." : "Não foi possível copiar." })}><Copy className="h-4 w-4" />Copiar mensagem</button>
              <button type="button" className="btn-ghost min-h-11" disabled={!!busy || dirty} onClick={() => run("send", async () => { if (await act(l.id, "send", { canal: "whatsapp" })) toast({ text: `${l.nome}: enviada.`, undo: undo(l.id) }); })}><Check className="h-4 w-4" />Marcar enviada</button>
            </>
          ) : (
            <>
              <a href={l.tel ?? undefined} className="btn-primary min-h-11"><Phone className="h-4 w-4" />Ligar</a>
              <button type="button" className="btn-ghost min-h-11" disabled={!!busy} onClick={() => run("send", async () => { if (await act(l.id, "send", { canal: "chamada" })) toast({ text: `${l.nome}: contactado.`, undo: undo(l.id) }); })}><Check className="h-4 w-4" />Marcar como contactado</button>
            </>
          )}
        </div>
      )}

      {l.etapa === "enviada" && !l.excluida && (
        <div className="grid gap-2">
          <div className="flex flex-wrap gap-2">
            <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="Nota (opcional)" aria-label="Nota sobre a resposta" className="input min-h-11 flex-[1_1_200px]" />
            {(["interessado", "reuniao", "sem_interesse"] as const).map((r) => (
              <button key={r} type="button" disabled={!!busy}
                className={r === "sem_interesse" ? "btn min-h-11 border border-hot-100 bg-white text-hot-700 hover:bg-hot-50" : "btn min-h-11 border border-signal-100 bg-signal-50 text-signal-700 hover:bg-signal-100"}
                onClick={() => run(r, async () => {
                  if (await act(l.id, "respond", { resultado: r, nota: note })) toast({ text: `${l.nome}: ${RES_LABEL[r].toLowerCase()}.${r === "sem_interesse" ? " Foi para a lista de exclusão." : ""}`, undo: undo(l.id) });
                })}>
                {RES_LABEL[r]}
              </button>
            ))}
          </div>
          {l.followup && l.followup_msg && (
            <div className="rounded-xl bg-warm-50 p-3 text-sm text-warm-700 ring-1 ring-inset ring-warm-100">
              <p className="font-medium">Follow-up sugerido</p>
              <p className="mt-1">{l.followup_msg}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {l.followup_wa ? <a href={l.followup_wa} target="_blank" rel="noopener noreferrer" className="btn-signal min-h-11"><MessageCircle className="h-4 w-4" />Abrir follow-up</a>
                  : <a href={l.tel ?? undefined} className="btn-primary min-h-11"><Phone className="h-4 w-4" />Ligar</a>}
                <button type="button" className="btn-ghost min-h-11" disabled={!!busy} onClick={() => run("fu", async () => { if (await act(l.id, "followup")) toast({ text: "Follow-up registado.", undo: undo(l.id, "followup") }); })}><Check className="h-4 w-4" />Follow-up enviado</button>
              </div>
            </div>
          )}
        </div>
      )}
      {l.etapa === "respondida" && l.nota && <p className="text-sm text-ink-500">Nota: {l.nota}</p>}

      <div className="flex flex-wrap items-center gap-2 border-t border-ink-100 pt-3">
        {l.url_maps && <a href={l.url_maps} target="_blank" rel="noopener noreferrer" className="btn-ghost min-h-11 py-1.5"><MapPin className="h-4 w-4" />Maps</a>}
        {l.etapa === "enviada" && !l.excluida && <button type="button" className="btn-ghost min-h-11 py-1.5" disabled={!!busy} onClick={() => run("undo", async () => { if (await act(l.id, "undo")) toast({ text: "Envio anulado." }); })}>Anular envio</button>}
        {l.etapa === "respondida" && <button type="button" className="btn-ghost min-h-11 py-1.5" disabled={!!busy} onClick={() => run("undo", async () => { if (await act(l.id, "undo")) toast({ text: "Resposta anulada." }); })}>Anular resposta</button>}
        {!l.excluida
          ? <button type="button" className="btn-ghost min-h-11 py-1.5" disabled={!!busy} onClick={() => run("ex", async () => { if (await act(l.id, "exclude")) toast({ text: `${l.nome} não volta a ser contactado.`, undo: undo(l.id, "exclude") }); })}><Ban className="h-4 w-4" />Não contactar</button>
          : l.resultado !== "sem_interesse" && <button type="button" className="btn-ghost min-h-11 py-1.5" disabled={!!busy} onClick={() => run("unex", () => act(l.id, "undo", { what: "exclude" }))}>Voltar a permitir</button>}
        {l.invalido && <button type="button" className="btn-ghost min-h-11 py-1.5" disabled={!!busy} onClick={() => run("uninv", () => act(l.id, "undo", { what: "invalid" }))}>Número afinal válido</button>}
        {owner && team.length > 1 && (
          <label className="ml-auto flex items-center gap-2 text-xs text-ink-500">
            Atribuída a
            <select
              aria-label={`Reatribuir ${l.nome}`}
              value={l.atribuida_a}
              onChange={(e) => {
                const to = Number(e.target.value), prev = l.atribuida_a;
                run("assign", async () => {
                  if (await act(l.id, "assign", { user_id: to })) toast({ text: `Reatribuído a ${team.find((t) => t.id === to)?.name}.`, undo: async () => { await act(l.id, "assign", { user_id: prev }); } });
                });
              }}
              className="min-h-11 rounded-lg border border-ink-200 bg-white px-2 text-sm"
            >
              {team.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </label>
        )}
      </div>
    </article>
  );
}

// =====================================================================
function Sprint({ scope, close, toast, used: used0, limit, onSent }: {
  scope: { campanha: string; pessoa: string }; close: () => void; toast: (t: Omit<Toast, "id">) => void; used: number; limit: number; onSent: () => void;
}) {
  const [queue, setQueue] = useState<Lead[] | null>(null);
  const [i, setI] = useState(0);
  const [ask, setAsk] = useState(false);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(0);
  const [used, setUsed] = useState(used0);
  const opened = useRef(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const openRef = useRef<HTMLAnchorElement>(null);
  const yesRef = useRef<HTMLButtonElement>(null);
  const l = queue?.[i] ?? null;

  useEffect(() => {
    dialog.current?.showModal();
    (async () => {
      const r = await funnelLeads({ ...scope, fila: "1", limite: "100" });
      if (!r.ok) { toast({ text: r.error, bad: true }); return close(); }
      setQueue(r.data.leads);
    })();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { setMsg(l?.mensagem ?? ""); setAsk(false); opened.current = false; setTimeout(() => openRef.current?.focus(), 0); }, [l?.id, l?.mensagem]);
  useEffect(() => { if (ask) yesRef.current?.focus(); }, [ask]);

  // Ao voltar do WhatsApp, pergunta "Enviaste?"
  useEffect(() => {
    const vis = () => { if (document.visibilityState === "visible" && opened.current) { opened.current = false; setAsk(true); } };
    document.addEventListener("visibilitychange", vis);
    return () => document.removeEventListener("visibilitychange", vis);
  }, []);

  const saveEdit = async (): Promise<Lead | null> => {
    if (!l) return null;
    if (msg.trim() === (l.mensagem ?? "").trim()) return l;
    const r = await funnelLeadAction(l.id, "edit", { mensagem: msg });
    if (!r.ok) { toast({ text: r.error, bad: true }); return null; }
    setQueue((q) => q!.map((x) => (x.id === l.id ? r.data : x)));
    return r.data;
  };

  const doIt = async (what: "sent" | "skip" | "invalid") => {
    if (!l || busy) return;
    setBusy(true);
    try {
      if (what === "skip") { setI((x) => x + 1); return; }
      if (what === "sent") {
        if (!(await saveEdit())) return;
        const r = await funnelLeadAction(l.id, "send", { canal: l.tipo_tel === "movel" ? "whatsapp" : "chamada" });
        if (!r.ok) return toast({ text: r.error, bad: true });
        setDone((d) => d + 1); setUsed((u) => u + 1); onSent();
        const removed = l;
        setQueue((q) => q!.filter((x) => x.id !== removed.id));
        toast({ text: `${removed.nome}: enviada.`, undo: async () => {
          const u = await funnelLeadAction(removed.id, "undo", {}); if (!u.ok) throw new Error(u.error);
          setDone((d) => d - 1); setUsed((x) => x - 1); setQueue((q) => [u.data, ...(q ?? [])]); setI(0); onSent();
        } });
      } else {
        const r = await funnelLeadAction(l.id, "invalid");
        if (!r.ok) return toast({ text: r.error, bad: true });
        const removed = l;
        setQueue((q) => q!.filter((x) => x.id !== removed.id));
        toast({ text: `${removed.nome}: número marcado como inválido.`, undo: async () => {
          const u = await funnelLeadAction(removed.id, "undo", { what: "invalid" }); if (!u.ok) throw new Error(u.error);
          setQueue((q) => [u.data, ...(q ?? [])]); setI(0);
        } });
      }
    } finally { setBusy(false); }
  };

  const open = async (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (!l) return;
    if (msg.trim() !== (l.mensagem ?? "").trim()) {
      e.preventDefault();
      const win = window.open("", "_blank");
      const nl = await saveEdit();
      if (!nl) { win?.close(); return; }
      if (win) { win.opener = null; win.location.href = (nl.tipo_tel === "movel" ? nl.wa : nl.tel) ?? ""; }
    }
    if (l.tipo_tel === "movel") { opened.current = true; setTimeout(() => setAsk(true), 400); }
  };

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.matches("textarea, input") || e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === "enter" && !ask && t.tagName !== "BUTTON" && t.tagName !== "A") { e.preventDefault(); openRef.current?.click(); }
      else if (k === "s") { e.preventDefault(); doIt("sent"); }
      else if (k === "n") { e.preventDefault(); doIt("skip"); }
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  });

  const near = used >= limit * 0.8 && used < limit, full = used >= limit;
  return (
    <dialog ref={dialog} onClose={close} aria-labelledby="sprintTitle" className="m-0 h-dvh max-h-none w-screen max-w-none bg-ink-950 p-0 text-white backdrop:bg-black/70">
      <div className="mx-auto flex h-full max-w-2xl flex-col gap-4 px-4 py-4 md:px-6">
        <div className="flex items-center gap-3">
          <h2 id="sprintTitle" className="text-xs font-semibold uppercase tracking-[0.2em] text-ink-300">Modo Sprint</h2>
          <span className="ml-auto text-sm tabular-nums text-ink-400">{l && queue ? `${i + 1} de ${queue.length} · ` : ""}{used}/{limit} hoje</span>
          <button type="button" onClick={() => dialog.current?.close()} aria-label="Fechar o Modo Sprint" className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/10 text-ink-300 hover:text-white"><X className="h-5 w-5" /></button>
        </div>

        <div className="flex flex-1 flex-col gap-4 overflow-auto">
          {!queue ? (
            <div className="grid flex-1 place-items-center text-ink-400"><Loader2 className="h-6 w-6 animate-spin" aria-label="A carregar" /></div>
          ) : !l ? (
            <div className="grid flex-1 place-content-center justify-items-center gap-3 text-center">
              <strong className="text-xl">Fila terminada.</strong>
              <span className="text-ink-400">{done} {done === 1 ? "envio" : "envios"} nesta sessão.</span>
              <button type="button" className="btn-signal min-h-12" onClick={() => dialog.current?.close()}>Voltar ao funil</button>
            </div>
          ) : (
            <>
              <div>
                <h3 className="break-words text-2xl font-semibold leading-tight md:text-3xl">{l.nome}</h3>
                <p className="mt-1 flex flex-wrap gap-x-3 text-sm text-ink-400"><span>{l.categoria}</span>{l.cidade && <span>{l.cidade}</span>}<span className="tabular-nums">{l.telefone}</span></p>
                <div className="mt-2 flex flex-wrap gap-2 text-xs">
                  {l.tipo_tel === "movel" ? <span className="inline-flex h-7 items-center gap-1 rounded-full bg-signal-500/15 px-2.5 text-signal-300"><MessageCircle className="h-3 w-3" />WhatsApp</span>
                    : <span className="inline-flex h-7 items-center gap-1 rounded-full bg-white/10 px-2.5 text-ink-200"><Phone className="h-3 w-3" />Fixo</span>}
                  {l.site_tipo === "so_redes" && <span className="inline-flex h-7 items-center rounded-full bg-warm-500/15 px-2.5 text-warm-100">Só redes sociais</span>}
                  {l.url_maps && <a href={l.url_maps} target="_blank" rel="noopener noreferrer" className="inline-flex h-11 items-center gap-1 rounded-full border border-white/10 px-3 text-ink-200 hover:text-white"><MapPin className="h-3 w-3" />Maps</a>}
                </div>
              </div>
              {full ? <p className="rounded-xl bg-hot-500/15 px-3 py-2 text-sm text-hot-100">Atingiste o limite diário de {limit} envios.</p>
                : near ? <p className="rounded-xl bg-warm-500/15 px-3 py-2 text-sm text-warm-100">Estás perto do limite diário ({used}/{limit}).</p> : null}
              <textarea value={msg} onChange={(e) => setMsg(e.target.value)} maxLength={1000} rows={6} aria-label="Mensagem"
                className="min-h-40 max-h-[50dvh] w-full resize-y rounded-xl [field-sizing:content] border border-white/10 bg-white/5 p-3 leading-relaxed text-white outline-none focus:border-signal-400" />
              {l.guiao && l.tipo_tel === "fixo" && (
                <ol className="list-decimal space-y-1 rounded-xl bg-white/5 py-3 pl-8 pr-4 text-sm text-ink-200" aria-label="Guião de chamada">{l.guiao.map((s) => <li key={s}>{s}</li>)}</ol>
              )}
              {ask && (
                <div className="grid gap-3 rounded-2xl border border-signal-400/40 bg-signal-500/10 p-4" role="group" aria-labelledby="askT">
                  <p id="askT" className="text-lg font-semibold">Enviaste?</p>
                  <div className="grid grid-cols-3 gap-2">
                    <button ref={yesRef} type="button" className="min-h-13 rounded-xl bg-signal-500 px-2 font-semibold text-white hover:bg-signal-400" onClick={() => doIt("sent")}>Sim → próximo</button>
                    <button type="button" className="min-h-13 rounded-xl border border-white/15 px-2 hover:bg-white/5" onClick={() => doIt("skip")}>Saltar</button>
                    <button type="button" className="min-h-13 rounded-xl border border-hot-500/50 px-2 text-hot-100 hover:bg-hot-500/10" onClick={() => doIt("invalid")}>Número errado</button>
                  </div>
                </div>
              )}
              <div className="mt-auto grid gap-2.5">
                {l.tipo_tel === "movel" ? (
                  <a ref={openRef} href={l.wa ?? undefined} target="_blank" rel="noopener noreferrer" onClick={open}
                    className="flex min-h-14 items-center justify-center gap-2 rounded-xl bg-signal-500 text-lg font-semibold text-white hover:bg-signal-400">
                    <MessageCircle className="h-5 w-5" />Abrir WhatsApp
                  </a>
                ) : (
                  <a ref={openRef} href={l.tel ?? undefined} className="flex min-h-14 items-center justify-center gap-2 rounded-xl bg-white text-lg font-semibold text-ink-900 hover:bg-ink-100">
                    <Phone className="h-5 w-5" />Ligar
                  </a>
                )}
                <div className="grid grid-cols-2 gap-2.5">
                  {l.tipo_tel === "movel"
                    ? <button type="button" className="min-h-14 rounded-xl border border-white/15 hover:bg-white/5" onClick={async () => toast({ text: (await copyText(msg)) ? "Mensagem copiada." : "Não foi possível copiar." })}><Copy className="mr-2 inline h-4 w-4" />Copiar</button>
                    : <button type="button" className="min-h-14 rounded-xl border border-signal-400/50 text-signal-300 hover:bg-signal-500/10" onClick={() => doIt("sent")}>Marcar como contactado</button>}
                  <button type="button" className="min-h-14 rounded-xl border border-white/15 hover:bg-white/5" onClick={() => doIt("skip")}>Saltar</button>
                </div>
                <button type="button" className="min-h-14 rounded-xl border border-hot-500/50 text-hot-100 hover:bg-hot-500/10" onClick={() => doIt("invalid")}>Número errado</button>
                <p className="hidden text-center text-xs text-ink-400 md:block">
                  <kbd className="rounded border border-white/20 px-1.5">Enter</kbd> abrir · <kbd className="rounded border border-white/20 px-1.5">S</kbd> marcar enviado · <kbd className="rounded border border-white/20 px-1.5">N</kbd> saltar · <kbd className="rounded border border-white/20 px-1.5">Esc</kbd> sair
                </p>
              </div>
            </>
          )}
        </div>
      </div>
    </dialog>
  );
}

// =====================================================================
function SettingsDialog({ settings, close, onSaved }: { settings: Settings; close: () => void; onSaved: (s: Settings) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [v, setV] = useState({ limite_diario: String(settings.limite_diario), dias_followup: String(settings.dias_followup), assinatura: settings.assinatura });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { ref.current?.showModal(); }, []);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr("");
    const r = await funnelSaveSettings({ limite_diario: Number(v.limite_diario), dias_followup: Number(v.dias_followup), assinatura: v.assinatura });
    setBusy(false);
    if (!r.ok) return setErr(r.error);
    onSaved(r.data); ref.current?.close();
  };
  return (
    <dialog ref={ref} onClose={close} aria-labelledby="setT" className="m-auto w-[min(440px,calc(100%-32px))] rounded-2xl p-0 backdrop:bg-black/60">
      <form onSubmit={save} className="grid gap-4 p-6">
        <h2 id="setT" className="text-lg font-semibold">Definições do funil</h2>
        <label><span className="label">Limite diário de envios por pessoa</span><input className="input min-h-11" type="number" min={1} max={500} required value={v.limite_diario} onChange={(e) => setV({ ...v, limite_diario: e.target.value })} /></label>
        <label><span className="label">Dias até ao follow-up</span><input className="input min-h-11" type="number" min={1} max={60} required value={v.dias_followup} onChange={(e) => setV({ ...v, dias_followup: e.target.value })} /></label>
        <label><span className="label">Assinatura ({"{remetente}"} = nome de quem envia)</span><input className="input min-h-11" maxLength={60} required value={v.assinatura} onChange={(e) => setV({ ...v, assinatura: e.target.value })} /></label>
        {err && <p className="text-sm text-hot-700" role="alert">{err}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost min-h-11" onClick={() => ref.current?.close()}>Cancelar</button>
          <button className="btn-signal min-h-11" disabled={busy}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}Guardar</button>
        </div>
      </form>
    </dialog>
  );
}
