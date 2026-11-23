import Link from "next/link";
import { LogoMark } from "@/components/Logo";

export default function NotFound() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center px-5 text-center">
      <LogoMark className="h-12 w-12" />
      <p className="mt-6 font-mono text-sm text-ink-400">404</p>
      <h1 className="mt-2 text-2xl font-semibold tracking-tight">Página não encontrada</h1>
      <p className="mt-2 max-w-sm text-sm text-ink-500">O endereço não existe ou não tem acesso a este conteúdo.</p>
      <Link href="/app" className="btn-primary mt-8">Voltar ao painel</Link>
    </div>
  );
}
