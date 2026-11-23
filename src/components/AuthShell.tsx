import Link from "next/link";
import { Logo } from "./Logo";

export function AuthShell({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh md:grid-cols-2">
      <div className="relative hidden overflow-hidden bg-ink-950 p-10 text-white md:flex md:flex-col md:justify-between">
        <div className="pointer-events-none absolute -right-40 -top-40 h-[560px] w-[560px] rounded-full border border-signal-400/15" />
        <div className="pointer-events-none absolute -right-20 -top-20 h-[400px] w-[400px] rounded-full border border-signal-400/20" />
        <div className="radar-sweep pointer-events-none absolute -right-40 -top-40 h-[560px] w-[560px] rounded-full [background:conic-gradient(from_0deg,rgba(61,212,146,0.18),transparent_20%)]" />
        <Link href="/" className="relative">
          <Logo dark />
        </Link>
        <blockquote className="relative max-w-md">
          <p className="text-2xl font-medium leading-snug tracking-tight">
            “Quem pesquisa no Google e não vos encontra, acaba por marcar noutro sítio.”
          </p>
          <p className="mt-4 text-sm text-ink-400">É aí que entra o LeadRadar.</p>
        </blockquote>
      </div>
      <div className="flex items-center justify-center px-5 py-12">
        <div className="w-full max-w-sm">
          <Link href="/" className="mb-10 inline-block md:hidden">
            <Logo />
          </Link>
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          <p className="mt-2 text-sm text-ink-500">{subtitle}</p>
          <div className="mt-8">{children}</div>
        </div>
      </div>
    </div>
  );
}
