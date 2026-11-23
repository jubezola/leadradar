"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { diagnosePendingAction } from "@/app/actions";

/** Analisa em lotes os sites ainda por diagnosticar, mostrando o progresso, e atualiza a lista à medida que avança. */
export function DiagnosisProgress({ searchId, pending, total }: { searchId: number; pending: number; total: number }) {
  const router = useRouter();
  const [remaining, setRemaining] = useState(pending);
  const [error, setError] = useState(false);
  const started = useRef(false);
  const initial = useRef(pending);

  useEffect(() => {
    if (started.current || pending === 0) return;
    started.current = true;
    let cancelled = false;
    (async () => {
      let left = pending;
      let rounds = 0;
      while (left > 0 && !cancelled) {
        try {
          const res = await diagnosePendingAction(searchId);
          if (res.remaining >= left && ++rounds > 3) break; // não está a avançar
          left = res.remaining;
          setRemaining(left);
          router.refresh();
        } catch {
          setError(true);
          break;
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [searchId, pending, router]);

  if (initial.current === 0) return null;
  const done = initial.current - remaining;
  const pct = initial.current ? Math.round((done / initial.current) * 100) : 100;

  if (remaining === 0) {
    return (
      <div className="mb-4 rounded-2xl border border-signal-100 bg-signal-50 px-4 py-3 text-sm text-signal-700">
        Análise concluída: {total} empresas diagnosticadas e pontuadas.
      </div>
    );
  }

  return (
    <div className="card mb-4 p-4">
      <div className="flex items-center justify-between gap-3 text-sm">
        <span className="flex items-center gap-2 font-medium">
          {!error && <Loader2 className="h-4 w-4 animate-spin text-signal-500" />}
          {error ? "A análise parou. Recarregue a página para continuar." : "A analisar os sites (segurança, velocidade, celular)…"}
        </span>
        <span className="font-mono text-xs text-ink-500">
          {done}/{initial.current}
        </span>
      </div>
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-ink-100">
        <div className="h-full rounded-full bg-signal-500 transition-all" style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-2 text-xs text-ink-500">Pode continuar a trabalhar: as pontuações vão aparecendo à medida que cada site é analisado.</p>
    </div>
  );
}
