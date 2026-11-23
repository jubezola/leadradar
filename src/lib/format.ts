/** As datas do SQLite (datetime('now')) estão em UTC, sem sufixo. */
export const sqlDate = (s: string) => new Date(s.includes("T") ? s : `${s.replace(" ", "T")}Z`);

export const fmtDateTime = (s: string) =>
  sqlDate(s).toLocaleString("pt-PT", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Lisbon" });

export const fmtDay = (isoDay: string) =>
  new Date(`${isoDay}T12:00:00Z`).toLocaleDateString("pt-PT", { day: "2-digit", month: "short" });

export const todayIso = () => new Date().toISOString().slice(0, 10);

export const eur = (v: number) =>
  new Intl.NumberFormat("pt-PT", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(v);
