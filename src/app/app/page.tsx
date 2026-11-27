import { requireUser } from "@/lib/auth";
import { all, isTemporaryDb } from "@/lib/db";
import { getFunnelSettings } from "@/lib/funnel";
import { getSetting, SETTING_KEYS } from "@/lib/settings";
import { FunnelApp } from "@/components/funnel/FunnelApp";

export const metadata = { title: "Prospetar | LeadRadar" };

export default async function ProspectPage() {
  const user = await requireUser();
  const team = user.role === "owner"
    ? await all<{ id: number; name: string }>(`SELECT id, name FROM users WHERE active = 1 AND kind = 'team' ORDER BY role DESC, name`)
    : [];
  return (
    <FunnelApp
      boot={{
        user: { id: Number(user.id), name: user.name, role: user.role },
        team: team.map((t) => ({ id: Number(t.id), name: t.name })),
        settings: await getFunnelSettings(),
        temporario: isTemporaryDb(),
        googleKey: !!(await getSetting(SETTING_KEYS.googlePlaces)),
        aiKey: !!(await getSetting(SETTING_KEYS.anthropic)),
      }}
    />
  );
}
