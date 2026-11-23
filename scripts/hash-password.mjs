// Gera o hash (em base64) de uma senha, para colar em OWNER_PASSWORD_1_HASH_B64 / OWNER_PASSWORD_2_HASH_B64.
// Uso: npm run hash-password -- "a-sua-senha"
import bcrypt from "bcryptjs";

const pw = process.argv[2];
if (!pw) {
  console.error('Uso: npm run hash-password -- "a-sua-senha"');
  process.exit(1);
}
console.log(Buffer.from(bcrypt.hashSync(pw, 12), "utf8").toString("base64"));
