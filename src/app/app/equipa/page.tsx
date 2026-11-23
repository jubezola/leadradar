import { requireOwner } from "@/lib/auth";
import { all } from "@/lib/db";
import { PageHeader } from "@/components/PageHeader";
import { CreateEmployeeForm, EmployeeRow } from "@/components/TeamForms";

export const metadata = { title: "Equipa | LeadRadar" };

export default async function TeamPage() {
  await requireOwner();
  const employees = await all<{ id: number; name: string; email: string; active: number; leads: number; won: number; last_login: string | null }>(
    `SELECT u.id, u.name, u.email, u.active,
       (SELECT COUNT(*) FROM leads WHERE assigned_to = u.id) AS leads,
       (SELECT COUNT(*) FROM leads WHERE assigned_to = u.id AND stage = 'ganho') AS won,
       NULL AS last_login
     FROM users u WHERE u.role = 'employee' AND u.kind = 'team' ORDER BY u.active DESC, u.name`,
  );

  return (
    <>
      <PageHeader
        title="Equipa"
        subtitle="Crie contas para os funcionários. Cada um vê apenas as suas pesquisas e os leads que lhe estão atribuídos. Ao desativar uma conta, o acesso termina de imediato."
      />
      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        <section className="card overflow-hidden">
          <h2 className="px-5 pt-5 font-semibold md:px-6">Funcionários ({employees.length})</h2>
          {employees.length === 0 ? (
            <p className="m-5 rounded-xl border border-dashed border-ink-200 px-4 py-10 text-center text-sm text-ink-500 md:m-6">
              Ainda não há funcionários.
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-ink-100">
              {employees.map((e) => (
                <EmployeeRow key={e.id} e={{ ...e, leads: Number(e.leads), won: Number(e.won) }} />
              ))}
            </ul>
          )}
        </section>
        <CreateEmployeeForm />
      </div>
    </>
  );
}
