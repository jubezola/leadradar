// E2E do funil (Playwright). Pré-requisitos: `npm run build` e `next start -p 3100` com LEADRADAR_FAKE_SEARCH=1.
// Uso: BASE=http://localhost:3100 node tests/funil-e2e.mjs
import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
const { chromium } = createRequire(import.meta.url)("playwright");

const BASE = process.env.BASE || "http://localhost:3100";
const OUT = process.env.E2E_OUT || "test-results";
mkdirSync(OUT, { recursive: true });
const errors = [];
const browser = await chromium.launch();
const ok = (s) => console.log("✓", s);

async function page(viewport, label) {
  const ctx = await browser.newContext({ viewport });
  await ctx.route(/wa\.me/, (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<title>WA</title>" }));
  const p = await ctx.newPage();
  p.on("console", (m) => { if (m.type() === "error" && !/favicon|Failed to load resource.*(404|wa\.me)/.test(m.text())) errors.push(`[${label}] ${m.text()}`); });
  p.on("pageerror", (e) => errors.push(`[${label}] ${e.message}`));
  p.on("dialog", (d) => { errors.push(`[${label}] dialog: ${d.message()}`); d.dismiss(); });
  return { ctx, p };
}
async function login(p, email, pw1, pw2) {
  await p.goto(BASE + "/login");
  await p.fill("#email", email); await p.fill("#password", pw1);
  await p.click("button[type=submit]");
  if (pw2) { await p.waitForURL(/verificar/); await p.fill("#password", pw2); await p.click("button[type=submit]"); }
  await p.waitForURL(BASE + "/app");
  await p.waitForSelector("#funilTitle");
}
const num = (p, label) => p.locator(`li:has(span:text-is("${label}")) [data-count-value]`).getAttribute("data-count-value").then(Number);

try {
  // ---------- dono cria funcionário ----------
  const { p: op } = await page({ width: 1280, height: 900 }, "dono");
  await login(op, "dono@teste.pt", "senha-um-123", "senha-dois-456");
  ok("login do dono em 2 passos → abre o funil");
  await op.goto(BASE + "/app/equipa");
  if (!(await op.locator("text=rui@teste.pt").count())) {
    await op.fill("#new-name", "Rui Costa"); await op.fill("#new-email", "rui@teste.pt"); await op.fill("#new-password", "senha-rui-123");
    await op.locator("form:has(#new-name) button").click();
    await op.waitForSelector("text=rui@teste.pt");
  }
  ok("dono criou o funcionário");

  // ---------- funcionário: fluxo completo a 1280 ----------
  const { ctx: c1, p } = await page({ width: 1280, height: 900 }, "rui@1280");
  await login(p, "rui@teste.pt", "senha-rui-123");
  await p.fill("input[list=funil-nichos]", "Esteticista");
  await p.locator("form[aria-label='Parâmetros da pesquisa'] input").nth(1).fill("Lisboa");
  await p.locator("form[aria-label='Parâmetros da pesquisa'] button[type=submit]").dblclick();
  const seen = new Set();
  for (let i = 0; i < 120; i++) {
    seen.add(await num(p, "Encontradas"));
    const running = await p.locator("text=A procurar…").count();
    if (!running && (await num(p, "Encontradas")) > 0 && (await num(p, "Escritas")) === (await num(p, "Encontradas"))) break;
    await p.waitForTimeout(250);
  }
  const found = await num(p, "Encontradas");
  assert.ok(found > 0, "encontrou leads");
  assert.equal(await num(p, "Escritas"), found, "todas escritas");
  assert.ok(seen.size >= 2, "contador subiu por lotes: " + [...seen]);
  await p.screenshot({ path: `${OUT}/desktop-escritas.png` });
  ok(`pesquisa + escrita: ${found} encontradas e escritas (contador: ${[...seen].join("→")})`);

  await p.reload(); await p.waitForSelector("#funilTitle");
  await p.waitForFunction((n) => document.querySelector("li [data-count-value]")?.getAttribute("data-count-value") === String(n), found);
  ok("recarregar mantém os contadores");

  // filtro por linha
  const row = p.locator("button[aria-pressed]").first();
  await row.click(); assert.equal(await row.getAttribute("aria-pressed"), "true"); await row.click();

  // regenerar + editar
  const card = p.locator("article:has(button:text('Regenerar'))").first();
  const before = await card.locator("textarea").inputValue();
  assert.ok(/y\.e\.s$/.test(before.trim()), "assinatura y.e.s");
  assert.ok(!/https?:/.test(before), "sem links");
  await card.locator("button:text('Regenerar')").click();
  await p.waitForTimeout(500);
  await card.locator("textarea").fill("Olá! Mensagem editada no teste, posso enviar um exemplo rápido?");
  await card.locator("button:text('Guardar')").click();
  await p.waitForSelector("text=Mensagem guardada.");
  ok("regenerar e editar mensagem");

  // Modo Sprint
  await p.click("button:has-text('Modo Sprint')");
  await p.waitForSelector("dialog[open] h3");
  const first = await p.textContent("dialog[open] h3");
  await p.keyboard.press("n");
  await p.waitForFunction((f) => document.querySelector("dialog[open] h3")?.textContent !== f, first);
  await p.keyboard.press("s");
  await p.waitForSelector("text=: enviada.");
  for (let i = 0; i < 20 && !(await p.locator("dialog[open] a:has-text('Abrir WhatsApp')").count()); i++) await p.keyboard.press("n");
  const href = await p.getAttribute("dialog[open] a:has-text('Abrir WhatsApp')", "href");
  assert.match(href, /^https:\/\/wa\.me\/(351|55)\d+\?text=/);
  const [pop] = await Promise.all([c1.waitForEvent("page"), p.click("dialog[open] a:has-text('Abrir WhatsApp')")]);
  await pop.close();
  await p.waitForSelector("text=Enviaste?");
  await p.click("button:text('Sim → próximo')");
  await p.waitForTimeout(400);
  await p.screenshot({ path: `${OUT}/desktop-sprint.png` });
  await p.keyboard.press("Escape");
  await p.waitForFunction(() => [...document.querySelectorAll("li")].some((li) => li.textContent.includes("Enviadas") && li.querySelector("[data-count-value]")?.getAttribute("data-count-value") === "2"));
  ok("Modo Sprint: N salta, S envia, WhatsApp + Enviaste?");

  // Respostas
  await p.selectOption("select[aria-label=Etapa]", "enviada");
  await p.waitForSelector("article button:text('Reunião marcada')");
  await p.locator("article input[aria-label='Nota sobre a resposta']").first().fill("Quinta às 10h");
  await p.locator("article button:text('Reunião marcada')").first().click();
  await p.waitForSelector("text=reuniões marcadas, text=reunião marcada", { timeout: 5000 }).catch(() => {});
  await p.waitForFunction(() => /taxa de resposta 50%/.test(document.body.textContent));
  await p.locator("article button:text('Sem interesse')").first().click();
  await p.locator("button:text('Anular')").last().click();
  await p.waitForSelector("text=Anulado.");
  await p.waitForFunction(() => /taxa de resposta 50%/.test(document.body.textContent));
  ok("respostas, taxa 50%, reunião e Anular");
  await p.selectOption("select[aria-label=Etapa]", "");
  await p.screenshot({ path: `${OUT}/desktop-respostas.png`, fullPage: true });

  // ---------- dono: deduplicação, vê tudo, reatribui ----------
  await op.goto(BASE + "/app");
  await op.waitForSelector("#funilTitle");
  await op.fill("input[list=funil-nichos]", "Esteticista");
  await op.locator("form[aria-label='Parâmetros da pesquisa'] input").nth(1).fill("Lisboa");
  await op.locator("form[aria-label='Parâmetros da pesquisa'] button[type=submit]").click();
  await op.waitForSelector("text=ignoradas (já contactadas ou excluídas)", { timeout: 30000 });
  assert.equal(await num(op, "Encontradas"), 0);
  ok("dono repete a pesquisa → tudo ignorado (sem leads sobrepostos)");
  await op.selectOption("select:has(option[value=todas])", "todas");
  await op.waitForFunction((n) => document.querySelector("li [data-count-value]")?.getAttribute("data-count-value") === String(n), found);
  await op.locator("select[aria-label^='Reatribuir']").first().selectOption({ label: "Dona Ana" });
  await op.waitForSelector("text=Reatribuído a Dona Ana");
  ok("dono vê todos os leads e reatribui");
  await op.click("button[aria-label='Definições do funil']");
  await op.fill("dialog[open] input[type=number] >> nth=0", "5");
  await op.click("dialog[open] button:text('Guardar')");
  await op.waitForSelector("text=Definições guardadas.");
  ok("dono altera o limite diário");

  // membro deixa de ver o lead reatribuído
  await p.reload(); await p.waitForSelector("#funilTitle");
  await p.waitForFunction((n) => document.querySelector("li [data-count-value]")?.getAttribute("data-count-value") === String(n - 1), found);
  assert.match(await p.textContent("section[aria-labelledby=funilTitle]"), /2\/5 hoje/);
  ok("membro vê só os seus leads; limite novo visível");

  // ---------- telemóvel 390 ----------
  const { p: mp } = await page({ width: 390, height: 844 }, "rui@390");
  await login(mp, "rui@teste.pt", "senha-rui-123");
  await mp.waitForTimeout(800);
  const overflow = await mp.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 0, "sem scroll horizontal: " + overflow);
  const small = await mp.$$eval("main button, main a.btn, main a[href^='http'], main select, main input", (els) =>
    els.filter((e) => e.offsetParent && e.type !== "hidden" && Math.max(e.getBoundingClientRect().height, e.closest("label")?.getBoundingClientRect().height || 0) < 44).map((e) => e.outerHTML.slice(0, 90)));
  assert.deepEqual(small, [], "alvos de toque < 44px");
  await mp.screenshot({ path: `${OUT}/mobile-funil.png` });
  await mp.click("button:has-text('Modo Sprint')");
  await mp.waitForSelector("dialog[open] h3");
  const box = await mp.locator("dialog[open] a:has-text('Abrir WhatsApp'), dialog[open] a:has-text('Ligar')").first().boundingBox();
  assert.ok(box.height >= 52 && box.width > 300, "botão grande no telemóvel");
  await mp.screenshot({ path: `${OUT}/mobile-sprint.png` });
  ok("390 px: sem overflow, alvos ≥ 44 px, Sprint em ecrã inteiro");

  assert.deepEqual(errors, [], "consola limpa");
  ok("consola sem erros");
  console.log("\nE2E OK");
} catch (e) {
  console.error("E2E FALHOU:", e.message, "\nErros de consola:", errors);
  process.exitCode = 1;
} finally {
  await browser.close();
}
