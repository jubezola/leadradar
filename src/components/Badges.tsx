import { DIAG_LABEL, type DiagStatus } from "@/lib/constants";
import { scoreTone } from "@/lib/score";

const DIAG_STYLE: Record<DiagStatus, string> = {
  none: "bg-hot-50 text-hot-700 ring-hot-100",
  social: "bg-warm-50 text-warm-700 ring-warm-100",
  weak: "bg-warm-50 text-warm-700 ring-warm-100",
  error: "bg-hot-50 text-hot-700 ring-hot-100",
  ok: "bg-signal-50 text-signal-700 ring-signal-100",
};

export function DiagBadge({ status, platform }: { status: DiagStatus | null; platform?: string | null }) {
  if (!status) return <span className="text-xs text-ink-400">A analisar…</span>;
  const label = status === "social" && platform ? `Só ${platform}` : DIAG_LABEL[status];
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${DIAG_STYLE[status]}`}>
      {label}
    </span>
  );
}

export function ScorePill({ score }: { score: number | null }) {
  if (score === null) return <span className="text-ink-400">–</span>;
  const tone = scoreTone(score);
  const cls =
    tone === "hot" ? "bg-signal-500 text-white" : tone === "warm" ? "bg-warm-100 text-warm-700" : "bg-ink-100 text-ink-600";
  return (
    <span className={`inline-flex min-w-11 items-center justify-center rounded-lg px-2 py-1 font-mono text-sm font-semibold tabular-nums ${cls}`}>
      {score}
    </span>
  );
}

export function ScoreRing({ score, size = 120 }: { score: number; size?: number }) {
  const r = 52;
  const c = 2 * Math.PI * r;
  const tone = scoreTone(score);
  const color = tone === "hot" ? "#17b877" : tone === "warm" ? "#e59a0c" : "#7d889c";
  return (
    <svg viewBox="0 0 120 120" width={size} height={size} role="img" aria-label={`Pontuação ${score} de 100`}>
      <circle cx="60" cy="60" r={r} fill="none" stroke="#e8ecf2" strokeWidth="10" />
      <circle
        cx="60" cy="60" r={r} fill="none" stroke={color} strokeWidth="10" strokeLinecap="round"
        strokeDasharray={`${(score / 100) * c} ${c}`} transform="rotate(-90 60 60)"
      />
      <text x="60" y="58" textAnchor="middle" dominantBaseline="middle" className="fill-ink-900 font-mono" fontSize="30" fontWeight="600">
        {score}
      </text>
      <text x="60" y="82" textAnchor="middle" className="fill-ink-400" fontSize="11">de 100</text>
    </svg>
  );
}

export function Stars({ rating, count }: { rating: number | null; count: number }) {
  if (rating === null) return <span className="text-sm text-ink-400">Sem avaliações</span>;
  return (
    <span className="inline-flex items-center gap-1 text-sm">
      <span className="text-warm-500">★</span>
      <span className="font-medium tabular-nums">{rating.toFixed(1).replace(".", ",")}</span>
      <span className="text-ink-400 tabular-nums">({count})</span>
    </span>
  );
}

export function DemoTag() {
  return (
    <span className="inline-flex items-center rounded-md bg-ink-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-ink-500">
      Demo
    </span>
  );
}
