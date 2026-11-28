// Gera/atualiza o .env.local com a conta do dono (senhas guardadas só como hash bcrypt).
// Uso: npm run setup -- --email voce@exemplo.com --name "Nome" --password1 "senha1" --password2 "senha2"
import fs from "node:fs";

import bcrypt from "bcryptjs";

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, cur, i, arr) => {
    if (cur.startsWith("--")) acc.push([cur.slice(2), arr[i + 1]]);
    return acc;
  }, []),
);

const { email, name = "Dono", password1, password2 } = args;
if (!email || !password1 || !password2) {
  console.error('Uso: npm run setup -- --email voce@exemplo.com --name "Nome" --password1 "senha1" --password2 "senha2"');
  process.exit(1);
}
if (password1 === password2) {
  console.error("As duas senhas do dono têm de ser diferentes.");
  process.exit(1);
}

const file = ".env.local";
const existing = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : fs.readFileSync(".env.example", "utf8");
const env = new Map();
const order = [];
for (const line of existing.split(/\r?\n/)) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m) {
    env.set(m[1], m[2]);
    order.push(m[1]);
  } else order.push(line);
}

const b64 = (s) => Buffer.from(s, "utf8").toString("base64");
const set = (k, v) => {
  if (!env.has(k)) order.push(k);
  env.set(k, v);
};

set("OWNER_EMAIL", email.trim().toLowerCase());
set("OWNER_NAME", JSON.stringify(name));
set("OWNER_PASSWORD_1_HASH_B64", b64(bcrypt.hashSync(password1, 12)));
set("OWNER_PASSWORD_2_HASH_B64", b64(bcrypt.hashSync(password2, 12)));
if (!env.get("DATABASE_URL")) set("DATABASE_URL", "postgres://USER:SENHA@HOST:5432/postgres");

const out = order.map((k) => (env.has(k) ? `${k}=${env.get(k)}` : k)).join("\n");
fs.writeFileSync(file, out.endsWith("\n") ? out : out + "\n");
console.log(`✔ ${file} atualizado. Dono: ${email}. Reinicie a aplicação para aplicar.`);
