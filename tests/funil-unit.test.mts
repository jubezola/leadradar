// Testes unitários do funil. Uso: node --test tests/funil-unit.test.mts
import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyPhone, waLink, telLink } from "../src/lib/phone.ts";
import { firstMessage, followUpMessage, callScript, type MsgLead } from "../src/lib/funnel-messages.ts";

test("telefones PT e BR", () => {
  assert.deepEqual(classifyPhone("+351 912 345 678"), { e164: "+351912345678", tipo: "movel", pais: "PT" });
  assert.deepEqual(classifyPhone("+351 213 456 789"), { e164: "+351213456789", tipo: "fixo", pais: "PT" });
  assert.deepEqual(classifyPhone("(47) 99123-4567", "BR"), { e164: "+5547991234567", tipo: "movel", pais: "BR" });
  assert.deepEqual(classifyPhone("(47) 3371-1234", "BR"), { e164: "+554733711234", tipo: "fixo", pais: "BR" });
  assert.equal(classifyPhone("+55 47 99123-4567")?.tipo, "movel");
});
test("telefones inválidos", () => {
  for (const v of ["91234567", "9123456789", "abc", "", null, "+351 912 34", "800 123 456", "(47) 9912-34", "+44 20 7946 0958"]) assert.equal(classifyPhone(v as string), null, String(v));
});
test("wa.me codifica acentos e quebras de linha; só aceita E.164", () => {
  const link = waLink("+351912345678", "Olá, equipa!\nPosso enviar? — Zé, y.e.s")!;
  assert.equal(link, "https://wa.me/351912345678?text=Ol%C3%A1%2C%20equipa!%0APosso%20enviar%3F%20%E2%80%94%20Z%C3%A9%2C%20y.e.s");
  assert.equal(waLink("912345678", "x"), null);
  assert.equal(telLink("javascript:alert(1)"), null);
});

const base: MsgLead = { key: "osm:node/1", nome: "Café Avó", cidade: "Lisboa", nicho: "Café", categoria: "Café", avaliacao: 4.7, n_avaliacoes: 128, site_tipo: "nenhum", rede_social: null, pais: "PT" };
const ctx = { remetente: "Rita Sousa", assinatura: "{remetente}, y.e.s" };
test("mensagens: 4 linhas, 1 pergunta, sem links, assinatura, detalhe real, língua por país", () => {
  for (let v = 0; v < 12; v++) {
    const m = firstMessage(base, ctx, v);
    assert.equal(m.split("\n").length, 4);
    assert.equal((m.match(/\?/g) || []).length, 1);
    assert.ok(m.endsWith("— Rita, y.e.s"));
    assert.ok(!/https?:|www\./.test(m));
    assert.match(m, /4,7★ com 128 avaliações/);
  }
  assert.match(firstMessage({ ...base, pais: "BR" }, ctx), /vocês/);
  assert.doesNotMatch(firstMessage({ ...base, n_avaliacoes: 1 }, ctx), /avaliações no Google/, "poucas avaliações não servem de detalhe");
  assert.match(firstMessage({ ...base, avaliacao: null, site_tipo: "so_redes", rede_social: "Instagram" }, ctx), /Instagram/);
});
test("variação natural entre leads e no Regenerar", () => {
  const set = new Set(Array.from({ length: 30 }, (_, i) => firstMessage({ ...base, key: "k" + i, nome: "X" }, ctx)));
  assert.ok(set.size >= 5);
  assert.ok(new Set([0, 1, 2, 3, 4, 5].map((v) => firstMessage(base, ctx, v))).size >= 3);
  assert.match(followUpMessage(base, ctx), /\?.*— Rita, y\.e\.s$/);
  assert.equal(callScript(base, ctx, firstMessage(base, ctx)).length, 3);
});
