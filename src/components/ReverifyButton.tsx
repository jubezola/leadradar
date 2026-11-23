"use client";
import { useState, useTransition } from "react";
import { Loader2, ShieldCheck } from "lucide-react";
import { reverifyAction, reverifyStaleAction, type ReverifyState } from "@/app/actions";

/** Re-verifica na Google o telefone, o site e se a empresa ainda existe. Sem businessId, trata o próximo lote de desatualizados. */
export function ReverifyButton({ businessId, label }: { businessId?: number; label?: string }) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<ReverifyState | null>(null);
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={() =>
          start(async () => setResult(businessId ? await reverifyAction(businessId) : await reverifyStaleAction()))
        }
        disabled={pending}
        className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-500 hover:text-ink-900 disabled:opacity-50"
        title="Volta a consultar a Google (usa créditos da Google Places)"
      >
        {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShieldCheck className="h-3.5 w-3.5" />}
        {pending ? "A verificar…" : label ?? "Verificar contactos"}
      </button>
      {result && (
        <span className={`text-xs ${"error" in result ? "text-red-600" : "text-ink-500"}`}>
          {"error" in result ? result.error : result.ok}
        </span>
      )}
    </span>
  );
}
