export function LogoMark({ className = "h-7 w-7" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      <rect width="32" height="32" rx="9" fill="#0b1220" />
      <circle cx="16" cy="16" r="9.5" fill="none" stroke="#3dd492" strokeOpacity=".35" strokeWidth="1.5" />
      <circle cx="16" cy="16" r="5" fill="none" stroke="#3dd492" strokeOpacity=".6" strokeWidth="1.5" />
      <path d="M16 16 L16 6.5 A9.5 9.5 0 0 1 24.2 11.2 Z" fill="#3dd492" fillOpacity=".55" />
      <circle cx="21" cy="12" r="1.8" fill="#3dd492" />
    </svg>
  );
}

export function Logo({ dark = false }: { dark?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <LogoMark />
      <span className={`text-[17px] font-semibold tracking-tight ${dark ? "text-white" : "text-ink-900"}`}>
        Lead<span className="text-signal-500">Radar</span>
      </span>
    </span>
  );
}
