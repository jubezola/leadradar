import Link from "next/link";
import { LogOut } from "lucide-react";
import { Logo } from "@/components/Logo";
import { Nav } from "@/components/Nav";
import { requireUser } from "@/lib/auth";
import { logoutAction } from "@/app/actions";
import { DailyLimitWidget } from "@/components/DailyLimitWidget";
import { DAILY_WHATSAPP_LIMIT } from "@/lib/constants";
import { whatsappSentToday } from "@/lib/services";
import { getSetting, SETTING_KEYS } from "@/lib/settings";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const isOwner = user.role === "owner";
  const sentToday = await whatsappSentToday(user.id);
  const demo = !(await getSetting(SETTING_KEYS.googlePlaces));

  const userBox = (
    <div className="flex items-center gap-3">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-signal-500/15 text-sm font-semibold text-signal-300">
        {user.name.slice(0, 1).toUpperCase()}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-white">{user.name}</p>
        <p className="text-xs text-ink-400">{isOwner ? "Dono" : "Funcionário"}</p>
      </div>
      <form action={logoutAction}>
        <button title="Sair" className="rounded-lg p-2 text-ink-400 hover:bg-white/5 hover:text-white">
          <LogOut className="h-4 w-4" />
          <span className="sr-only">Sair</span>
        </button>
      </form>
    </div>
  );

  return (
    <div className="min-h-dvh md:pl-64">
      <aside className="fixed inset-y-0 left-0 hidden w-64 flex-col bg-ink-950 p-4 md:flex">
        <Link href="/app" className="px-2 py-2">
          <Logo dark />
        </Link>
        <div className="mt-8 flex-1">
          <Nav isOwner={isOwner} />
        </div>
        <div className="border-t border-white/10 pt-4">{userBox}</div>
      </aside>

      <header className="sticky top-0 z-20 bg-ink-950 md:hidden">
        <div className="flex items-center justify-between px-4 py-3">
          <Link href="/app"><Logo dark /></Link>
          <form action={logoutAction}>
            <button className="flex items-center gap-1.5 text-sm text-ink-300"><LogOut className="h-4 w-4" /> Sair</button>
          </form>
        </div>
        <Nav isOwner={isOwner} mobile />
      </header>

      {demo && (
        <div className="border-b border-warm-100 bg-warm-50 px-5 py-2 text-center text-xs text-warm-700 md:px-8">
          Modo demonstração: as pesquisas usam empresas fictícias.{" "}
          {isOwner ? (
            <Link href="/app/configuracoes" className="font-medium underline">Configure a chave da Google Places API</Link>
          ) : (
            "Peça ao dono para configurar a Google Places API."
          )}
        </div>
      )}

      <DailyLimitWidget sent={sentToday} limit={DAILY_WHATSAPP_LIMIT} />

      <main className="mx-auto max-w-7xl px-4 py-6 md:px-8 md:py-10">{children}</main>
    </div>
  );
}
