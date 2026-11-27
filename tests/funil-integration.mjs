// Testes de integração das server actions do funil (sobre HTTP, como o browser as chama).
// Pré-requisitos: build + `next start -p 3100` com LEADRADAR_FAKE_SEARCH=1 e o E2E já corrido (cria o funcionário e leads).
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const { chromium } = createRequire(import.meta.url)("playwright");
const BASE = process.env.BASE || "http://localhost:3100";

const manifest = JSON.parse(readFileSync(".next/server/server-reference-manifest.json", "utf8")).node;
const ID = Object.fromEntries(Object.entries(manifest).map(([id, v]) => [v.exportedName, id]));
const ok = (s) => console.log("✓", s);

/** Chama uma server action como o React faz (POST com o cabeçalho Next-Action). Devolve o valor ou o redirect. */
async function call(ctx, name, args) {
  const res = await ctx.request.post(BASE + "/app", {
    headers: { "Next-Action": ID[name], "Content-Type": "text/plain;charset=UTF-8", Accept: "text/x-component", Origin: BASE },
    data: JSON.stringify(args), maxRedirects: 0,
  });
  const text = await res.text();
  const redirect = res.headers()["x-action-redirect"];
  const line = text.split("\n").find((l) => /^1:/.test(l));
  return { status: res.status(), redirect, value: line ? JSON.parse(line.slice(2)) : null };
}

const browser = await chromium.launch();
async function session(email, pw1, pw2) {
  const ctx = await browser.newContext();
  const p = await ctx.newPage();
  await p.goto(BASE + "/login");
  await p.fill("#email", email); await p.fill("#password", pw1); await p.click("button[type=submit]");
  if (pw2) { await p.waitForURL(/verificar/); await p.fill("#password", pw2); await p.click("button[type=submit]"); }
  await p.waitForURL(BASE + "/app");
  return ctx;
}

try {
  const anon = await browser.newContext();
  for (const [name, args] of [["funnelState", [{}]], ["funnelLeads", [{}]], ["funnelStart", [{ niche: "x", city: "y", requestKey: "abcdefgh1" }]], ["funnelLeadAction", [1, "send", {}]], ["funnelTick", [null]], ["funnelSaveSettings", [{ limite_diario: 1 }]]]) {
    const r = await call(anon, name, args);
    assert.ok(r.redirect?.includes("/login") || r.status === 303 || r.status === 307, `${name} sem sessão: ${r.status} ${r.redirect}`);
  }
  ok("sem sessão: todas as ações redirecionam para /login (401)");

  const owner = await session("dono@teste.pt", "senha-um-123", "senha-dois-456");
  const member = await session("rui@teste.pt", "senha-rui-123");

  const all = (await call(owner, "funnelLeads", [{ campanha: "todas", limite: "100" }])).value.data.leads;
  const ownerLead = all.find((l) => l.atribuida_nome === "Dona Ana");
  assert.ok(ownerLead, "há um lead do dono (reatribuído no E2E)");
  for (const action of ["send", "edit", "respond", "exclude", "regenerate"]) {
    const r = await call(member, "funnelLeadAction", [ownerLead.id, action, { mensagem: "Olá, isto é uma tentativa de alterar?", resultado: "interessado" }]);
    assert.equal(r.value.ok, false); assert.equal(r.value.status, 403, action);
  }
  const ai = await call(member, "funnelAiRewrite", [ownerLead.id]);
  assert.equal(ai.value.status, 403);
  const mine = (await call(member, "funnelLeads", [{ campanha: "todas", limite: "100" }])).value.data.leads;
  assert.ok(mine.every((l) => l.atribuida_nome === "Rui Costa"), "membro só vê os seus");
  assert.equal((await call(member, "funnelSaveSettings", [{ limite_diario: 1 }])).value.status, 403);
  assert.equal((await call(member, "funnelLeadAction", [mine[0].id, "assign", { user_id: 1 }])).value.status, 403);
  ok("membro: 403 em leads alheios, em definições e em reatribuição; vê só os seus");

  const bad = await call(member, "funnelLeadAction", [mine[0].id, "hack", {}]);
  assert.equal(bad.value.status, 400);
  const link = await call(member, "funnelLeadAction", [mine.find((l) => l.etapa === "escrita").id, "edit", { mensagem: "Veja em https://x.pt o exemplo, combinado?" }]);
  assert.equal(link.value.status, 400);
  ok("validação no servidor: ação inválida e links na 1.ª mensagem recusados");

  // START duplicado (duplo clique / dois pedidos simultâneos) → uma só campanha
  const body = { niche: "Barbearia", city: "Porto", country: "PT", depth: "normal", requestKey: "duplo-clique-001" };
  const [a, b, c] = await Promise.all([1, 2, 3].map(() => call(member, "funnelStart", [body])));
  assert.equal(a.value.data.id, b.value.data.id); assert.equal(b.value.data.id, c.value.data.id);
  const other = await call(member, "funnelStart", [{ ...body, requestKey: "outra-chave-002" }]);
  assert.equal(other.value.data.id, a.value.data.id, "uma pesquisa a correr por pessoa");
  ok("START idempotente: 3 pedidos simultâneos = 1 campanha");

  // Cancelamento a meio: 1 passo (pesquisa) + 1 lote, depois cancela
  await call(member, "funnelTick", [a.value.data.id]);
  await call(member, "funnelTick", [a.value.data.id]);
  let st = (await call(member, "funnelState", [{ campanha: String(a.value.data.id) }])).value.data;
  assert.equal(st.campanha.estado, "a_correr");
  const partial = st.counts.encontradas;
  assert.ok(partial > 0, "parcial gravado");
  assert.equal((await call(member, "funnelCancel", [a.value.data.id])).value.ok, true);
  await call(member, "funnelTick", [a.value.data.id]);
  st = (await call(member, "funnelState", [{ campanha: String(a.value.data.id) }])).value.data;
  assert.equal(st.campanha.estado, "cancelada");
  assert.equal(st.counts.encontradas, partial, "nada mais entra depois de cancelar");
  ok(`cancelamento a meio: ${partial} leads parciais guardados, estado cancelada`);

  // Invariante e taxa
  const s = (await call(owner, "funnelState", [{ campanha: "todas" }])).value.data.counts;
  assert.ok(s.encontradas >= s.escritas && s.escritas >= s.enviadas && s.enviadas >= s.respostas);
  ok(`invariante Encontradas ≥ Escritas ≥ Enviadas ≥ Respostas (${s.encontradas} ≥ ${s.escritas} ≥ ${s.enviadas} ≥ ${s.respostas})`);
  console.log("\nINTEGRAÇÃO OK");
} catch (e) {
  console.error("FALHOU:", e.message);
  process.exitCode = 1;
} finally {
  await browser.close();
}
