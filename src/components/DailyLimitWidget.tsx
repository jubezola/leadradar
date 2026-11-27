"use client";

import { useEffect, useRef, useState } from "react";
import { GripVertical, MessageCircle } from "lucide-react";

const KEY = "leadradar:daily-widget-pos";

/** Painel flutuante (meio-esquerda por defeito) com o contador diário de WhatsApp; arrastável com o rato/dedo. */
export function DailyLimitWidget({ sent, limit }: { sent: number; limit: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<{ dx: number; dy: number } | null>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);

  const clamp = (x: number, y: number) => {
    const el = ref.current;
    const w = el?.offsetWidth ?? 0;
    const h = el?.offsetHeight ?? 0;
    return {
      x: Math.min(Math.max(0, x), Math.max(0, window.innerWidth - w)),
      y: Math.min(Math.max(0, y), Math.max(0, window.innerHeight - h)),
    };
  };

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) ?? "null");
      if (saved && typeof saved.x === "number" && typeof saved.y === "number") setPos(clamp(saved.x, saved.y));
    } catch {}
    const onResize = () => setPos((p) => (p ? clamp(p.x, p.y) : p));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const onDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    drag.current = { dx: e.clientX - r.left, dy: e.clientY - r.top };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    setPos(clamp(e.clientX - drag.current.dx, e.clientY - drag.current.dy));
  };
  const onUp = () => {
    if (!drag.current) return;
    drag.current = null;
    setPos((p) => {
      if (p) localStorage.setItem(KEY, JSON.stringify(p));
      return p;
    });
  };

  const pct = Math.min(100, Math.round((sent / limit) * 100));
  const full = sent >= limit;
  const near = !full && sent >= limit * 0.8;
  const bar = full ? "bg-red-500" : near ? "bg-amber-400" : "bg-emerald-400";

  return (
    <div
      ref={ref}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      style={pos ? { left: pos.x, top: pos.y } : undefined}
      className={`${pos ? "" : "bottom-2 right-2 md:bottom-auto md:right-auto md:left-2 md:top-1/2 md:-translate-y-1/2"} fixed z-[9999] w-44 cursor-grab touch-none select-none rounded-xl border border-white/10 bg-ink-950/95 p-3 text-white shadow-2xl backdrop-blur active:cursor-grabbing`}
      title="Arrasta para mudar de lugar"
    >
      <div className="flex items-center gap-1.5 text-xs text-ink-300">
        <GripVertical className="h-3.5 w-3.5 text-ink-400" />
        <MessageCircle className="h-3.5 w-3.5" />
        <span>WhatsApp hoje</span>
      </div>
      <p className="mt-1 text-2xl font-semibold tabular-nums">
        {sent}
        <span className="text-sm font-normal text-ink-400"> / {limit}</span>
      </p>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10">
        <div className={`h-full ${bar}`} style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-1.5 text-[11px] text-ink-400">{full ? "Limite atingido. Continua amanhã." : `Restam ${limit - sent} contactos`}</p>
    </div>
  );
}
