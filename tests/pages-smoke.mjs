// Visita todas as páginas do LeadRadar (dono e funcionário) e falha se alguma der erro de servidor.
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE || "http://localhost:3100";
const b = await chromium.launch();
let bad = 0;
async function visit(email, p1, p2, paths) {
  const ctx = await b.newContext(); const p = await ctx.newPage();
  await p.goto(BASE + "/login"); await p.fill("#email", email); await p.fill("#password", p1); await p.click("button[type=submit]");
  if (p2) { await p.waitForURL(/verificar/); await p.fill("#password", p2); await p.click("button[type=submit]"); }
  await p.waitForURL(BASE + "/app");
  for (const path of paths) {
    if (path.includes("exportar")) {
      const rr = await ctx.request.get(BASE + path); const t = await rr.text();
      const ok = (email.startsWith("dono") ? rr.status() === 200 : rr.status() === 403) && t.length > 0; console.log(ok ? "✓" : "✗", email.split("@")[0], path, rr.status(), "(CSV)"); if (!ok) bad++; continue;
    }
    const r = await p.goto(BASE + path);
    const txt = (await p.textContent("body")) || "";
    const ok = r.status() === 200 && !/Application error|Internal Server Error|erro interno/i.test(txt);
    console.log(ok ? "✓" : "✗", email.split("@")[0], path, r.status()); if (!ok) bad++;
  }
}
const ids = process.env.IDS || "1";
const common = ["/app", "/app/painel", "/app/pesquisa", "/app/pesquisa/1", "/app/pesquisa/1?sort=name&status=none&min=50", "/app/contatos", "/app/contatos?q=a&nicho=Esteticista&sort=name&funil=fora", "/app/contatos?sort=rating", "/app/contatos/exportar", "/app/funil", `/app/empresa/${ids}`, "/app/em-breve"];
await visit("dono@teste.pt", "senha-um-123", "senha-dois-456", [...common, "/app/equipa", "/app/configuracoes", "/app/funil?pessoa=2"]);
await visit("rui@teste.pt", "senha-rui-123", null, common);
await b.close(); process.exit(bad ? 1 : 0);
