"use client";

import { useTransition } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { rediagnoseAction } from "@/app/actions";

export function RediagnoseButton({ businessId, withPagespeed }: { businessId: number; withPagespeed: boolean }) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      onClick={() => start(() => rediagnoseAction(businessId))}
      disabled={pending}
      className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-500 hover:text-ink-900 disabled:opacity-50"
      title={withPagespeed ? "Inclui o teste Google PageSpeed (pode demorar ~30 s)" : undefined}
    >
      {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
      {pending ? "A analisar…" : withPagespeed ? "Reanalisar com PageSpeed" : "Reanalisar"}
    </button>
  );
}
