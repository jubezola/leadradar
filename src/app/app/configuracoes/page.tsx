import { ShieldCheck } from "lucide-react";
import { requireOwner } from "@/lib/auth";
import { defaultLocale, settingSources } from "@/lib/settings";
import { PageHeader } from "@/components/PageHeader";
import { SettingsForm } from "@/components/SettingsForm";

export const metadata = { title: "Configurações | LeadRadar" };

export default async function SettingsPage() {
  const owner = await requireOwner();
  const [sources, locale] = await Promise.all([settingSources(), defaultLocale()]);

  return (
    <>
      <PageHeader title="Configurações" subtitle="Chaves de API e preferências. Só o dono tem acesso a esta página." />
      <SettingsForm sources={sources} locale={locale} />

      <section className="card mt-6 flex gap-4 p-5 md:p-6">
        <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-signal-600" />
        <div className="text-sm text-ink-600">
          <h3 className="font-medium text-ink-900">Conta do dono</h3>
          <p className="mt-1">
            Login com <span className="font-mono">{owner.email}</span> e duas senhas, em dois passos. As senhas não estão na base de
            dados: ficam como hash bcrypt no ficheiro <span className="font-mono">.env.local</span> do servidor. Para as mudar, corra{" "}
            <span className="font-mono">npm run setup</span> e reinicie a aplicação.
          </p>
          <p className="mt-2">Ao fim de 5 tentativas falhadas, o login fica bloqueado durante 15 minutos.</p>
        </div>
      </section>
    </>
  );
}
