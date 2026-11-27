"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutDashboard, Search, KanbanSquare, Users, Settings, Sparkles, BookUser, Radar } from "lucide-react";

const ITEMS = [
  { href: "/app", label: "Prospetar", icon: Radar, exact: true },
  { href: "/app/painel", label: "Painel", icon: LayoutDashboard },
  { href: "/app/pesquisa", label: "Pesquisa", icon: Search },
  { href: "/app/contatos", label: "Contatos", icon: BookUser },
  { href: "/app/funil", label: "CRM", icon: KanbanSquare },
  { href: "/app/em-breve", label: "Em breve", icon: Sparkles },
  { href: "/app/equipa", label: "Equipa", icon: Users, owner: true },
  { href: "/app/configuracoes", label: "Configurações", icon: Settings, owner: true },
];

type Item = (typeof ITEMS)[number] & { owner?: boolean };

export function Nav({ isOwner, mobile = false }: { isOwner: boolean; mobile?: boolean }) {
  const path = usePathname();
  const items = (ITEMS as readonly Item[]).filter((i) => (!i.owner || isOwner));
  const active = (href: string, exact?: boolean) =>
    exact ? path === href : path === href || path.startsWith(`${href}/`) || (href === "/app/pesquisa" && path.startsWith("/app/empresa"));

  if (mobile) {
    return (
      <nav className="flex gap-1 overflow-x-auto px-3 pb-2">
        {items.map((i) => (
          <Link
            key={i.href}
            href={i.href}
            className={`flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm ${active(i.href, i.exact) ? "bg-white/10 text-white" : "text-ink-300"}`}
          >
            <i.icon className="h-4 w-4" /> {i.label}
          </Link>
        ))}
      </nav>
    );
  }

  return (
    <nav className="space-y-1">
      {items.map((i) => {
        const on = active(i.href, i.exact);
        return (
          <Link
            key={i.href}
            href={i.href}
            className={`flex items-center gap-3 rounded-xl px-3 py-2 text-sm transition ${on ? "bg-white/10 font-medium text-white" : "text-ink-300 hover:bg-white/5 hover:text-white"}`}
          >
            <i.icon className={`h-[18px] w-[18px] ${on ? "text-signal-400" : ""}`} />
            {i.label}
          </Link>
        );
      })}
    </nav>
  );
}
