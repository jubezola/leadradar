import { redirect } from "next/navigation";
import { AuthShell } from "@/components/AuthShell";
import { LoginForm } from "@/components/LoginForms";
import { getCurrentUser } from "@/lib/auth";

export const metadata = { title: "Entrar | LeadRadar" };

export default async function LoginPage() {
  if (await getCurrentUser()) redirect("/app");
  return (
    <AuthShell title="Entrar no LeadRadar" subtitle="Acesso para a equipa e para assinantes.">
      <LoginForm />
    </AuthShell>
  );
}
