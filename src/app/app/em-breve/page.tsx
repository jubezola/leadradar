import { CreditCard, Sparkles, LayoutTemplate, Download } from "lucide-react";
import Link from "next/link";
import { PageHeader } from "@/components/PageHeader";
import { requireUser } from "@/lib/auth";

export const metadata = { title: "Em breve | LeadRadar" };

export default async function ComingSoon() {
  await requireUser();
  return (
    <>
      <PageHeader title="Em breve" subtitle="O que está a ser preparado para o LeadRadar." />

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card overflow-hidden">
          <div className="relative h-52 bg-ink-950 p-6">
            <div className="absolute inset-x-6 bottom-0 top-8 rounded-t-xl border border-white/10 bg-white/5 p-4">
              <div className="flex gap-1.5">
                <span className="h-2 w-2 rounded-full bg-white/20" />
                <span className="h-2 w-2 rounded-full bg-white/20" />
                <span className="h-2 w-2 rounded-full bg-white/20" />
              </div>
              <div className="mt-4 h-3 w-1/2 rounded bg-signal-400/60" />
              <div className="mt-2 h-2 w-3/4 rounded bg-white/15" />
              <div className="mt-1.5 h-2 w-2/3 rounded bg-white/15" />
              <div className="mt-4 grid grid-cols-3 gap-2">
                <div className="h-12 rounded bg-white/10" />
                <div className="h-12 rounded bg-white/10" />
                <div className="h-12 rounded bg-white/10" />
              </div>
            </div>
          </div>
          <div className="p-6">
            <h2 className="flex items-center gap-2 text-lg font-semibold"><Sparkles className="h-5 w-5 text-signal-500" /> Prévia automática do site</h2>
            <p className="mt-2 text-sm leading-relaxed text-ink-600">
              Para cada empresa, o LeadRadar vai gerar uma maqueta do site com o nome, os serviços, as avaliações e as fotos do Google.
              O vendedor chega com o produto já feito, não só com uma proposta.
            </p>
            <ul className="mt-4 space-y-2 text-sm text-ink-600">
              <li className="flex gap-2"><LayoutTemplate className="h-4 w-4 shrink-0 text-ink-400" /> Modelos por nicho (estética, restauração, saúde, serviços)</li>
              <li className="flex gap-2"><Download className="h-4 w-4 shrink-0 text-ink-400" /> Link de pré-visualização para enviar na mensagem</li>
            </ul>
            <button disabled className="btn-ghost mt-5">Gerar prévia · em breve</button>
          </div>
        </section>

      </div>
    </>
  );
}
