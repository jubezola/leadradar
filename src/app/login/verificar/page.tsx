import { redirect } from "next/navigation";
import { AuthShell } from "@/components/AuthShell";
import { OwnerStep2Form } from "@/components/LoginForms";
import { getCurrentUser, hasPendingOwnerSession } from "@/lib/auth";

export const metadata = { title: "Segunda senha | LeadRadar" };

export default async function VerifyPage() {
  if (await getCurrentUser()) redirect("/app");
  if (!(await hasPendingOwnerSession())) redirect("/login");
  return (
    <AuthShell title="Acesso de dono" subtitle="Passo 2 de 2. Tem 5 minutos para concluir.">
      <OwnerStep2Form />
    </AuthShell>
  );
}
