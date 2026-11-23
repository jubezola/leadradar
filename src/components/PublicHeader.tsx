import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Logo } from "./Logo";

export function PublicHeader({ loggedIn }: { loggedIn: boolean }) {
  return (
    <header className="border-b border-ink-100 bg-white">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-4">
        <Link href="/"><Logo /></Link>
        <nav className="flex items-center gap-2 text-sm">
          <Link href={loggedIn ? "/app" : "/login"} className="btn-ghost py-2">
            {loggedIn ? "Abrir painel" : "Entrar"} <ArrowRight className="h-4 w-4" />
          </Link>
        </nav>
      </div>
    </header>
  );
}
