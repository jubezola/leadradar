// Compila o Tailwind (src/styles/tailwind.css) para src/app/globals.css.
//
// Porquê um passo próprio em vez do plugin PostCSS? Em algumas máquinas Windows (Controlo de
// Aplicações / Smart App Control) o scanner nativo do Tailwind é bloqueado e cai para uma versão
// WASM que não consegue ler os ficheiros do projeto, gerando um CSS sem classes. Aqui extraímos
// nós as classes candidatas e passamo-las diretamente ao compilador, o que funciona em qualquer lado.
//
// Uso: node scripts/build-css.mjs [--watch]
import fs from "node:fs";
import path from "node:path";
import { compile, optimize } from "@tailwindcss/node";

const SRC_DIR = path.resolve("src");
const INPUT = path.join(SRC_DIR, "styles", "tailwind.css");
const OUTPUT = path.join(SRC_DIR, "app", "globals.css");
const CANDIDATE = /^-?[a-z@[][a-z0-9\-:/.[\]()%#,&>=*_+!]*$/i;

function collectCandidates() {
  const tokens = new Set();
  (function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(tsx?|jsx?|mdx?)$/.test(e.name)) {
        for (const t of fs.readFileSync(p, "utf8").split(/[\s"'`{}]+/)) {
          if (t.length > 1 && t.length < 160 && CANDIDATE.test(t)) tokens.add(t);
        }
      }
    }
  })(SRC_DIR);
  return [...tokens];
}

async function build() {
  const started = Date.now();
  const compiler = await compile(fs.readFileSync(INPUT, "utf8"), {
    base: path.dirname(INPUT),
    onDependency() {},
  });
  const raw = compiler.build(collectCandidates());
  const { code } = optimize(raw, { minify: process.env.NODE_ENV === "production" || !process.argv.includes("--watch") });
  const out = `/* Gerado por scripts/build-css.mjs a partir de src/styles/tailwind.css: não editar. */\n${code}`;
  const prev = fs.existsSync(OUTPUT) ? fs.readFileSync(OUTPUT, "utf8") : "";
  if (prev !== out) fs.writeFileSync(OUTPUT, out);
  console.log(`[css] globals.css gerado (${(out.length / 1024).toFixed(0)} KB, ${Date.now() - started} ms)`);
}

await build();

if (process.argv.includes("--watch")) {
  let timer = null;
  fs.watch(SRC_DIR, { recursive: true }, (_event, file) => {
    if (!file || file.endsWith("globals.css")) return;
    clearTimeout(timer);
    timer = setTimeout(() => build().catch((e) => console.error("[css]", e.message)), 150);
  });
  console.log("[css] a observar alterações em src/ …");
}
