import "server-only";
import pg from "pg";
import { AsyncLocalStorage } from "node:async_hooks";

// Postgres (Supabase, Neon, local…). O SQL do projeto foi escrito em dialeto SQLite; `toPg` traduz o essencial
// (placeholders, datetime/date('now'), INSERT OR IGNORE, LIKE, RETURNING id) para que as consultas fiquem iguais.

pg.types.setTypeParser(20, (v) => Number(v)); // BIGINT / COUNT → number (timestamps em ms cabem em 2^53)
pg.types.setTypeParser(1700, (v) => Number(v)); // NUMERIC (SUM) → number

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT,
  role TEXT NOT NULL CHECK (role IN ('owner','employee')),
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  stage TEXT NOT NULL CHECK (stage IN ('pending','full')),
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS login_attempts (
  id SERIAL PRIMARY KEY,
  key TEXT NOT NULL,
  success INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_login_attempts_key ON login_attempts(key, created_at);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT
);

CREATE TABLE IF NOT EXISTS searches (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  niche TEXT NOT NULL,
  city TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('google','demo')),
  result_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS businesses (
  id SERIAL PRIMARY KEY,
  place_id TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  address TEXT,
  city TEXT,
  niche TEXT,
  phone TEXT,
  website TEXT,
  rating DOUBLE PRECISION,
  review_count INTEGER NOT NULL DEFAULT 0,
  category TEXT,
  maps_url TEXT,
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS search_results (
  search_id INTEGER NOT NULL REFERENCES searches(id) ON DELETE CASCADE,
  business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  PRIMARY KEY (search_id, business_id)
);

CREATE TABLE IF NOT EXISTS diagnostics (
  business_id INTEGER PRIMARY KEY REFERENCES businesses(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('none','social','weak','ok','error')),
  https INTEGER,
  load_ms INTEGER,
  mobile_friendly INTEGER,
  pagespeed_score INTEGER,
  social_platform TEXT,
  issues TEXT NOT NULL DEFAULT '[]',
  checked_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS scores (
  business_id INTEGER PRIMARY KEY REFERENCES businesses(id) ON DELETE CASCADE,
  score INTEGER NOT NULL,
  breakdown TEXT NOT NULL DEFAULT '[]',
  computed_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS messages (
  id SERIAL PRIMARY KEY,
  business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id),
  channel TEXT NOT NULL CHECK (channel IN ('whatsapp','email')),
  locale TEXT NOT NULL CHECK (locale IN ('pt-PT','pt-BR')),
  subject TEXT,
  content TEXT NOT NULL,
  ai INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS leads (
  id SERIAL PRIMARY KEY,
  business_id INTEGER NOT NULL UNIQUE REFERENCES businesses(id) ON DELETE CASCADE,
  assigned_to INTEGER REFERENCES users(id),
  stage TEXT NOT NULL CHECK (stage IN ('contactado','respondeu','reuniao','proposta','ganho','perdido')),
  next_followup TEXT,
  deal_value DOUBLE PRECISION,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Vendas de assinaturas: o cliente paga por IBAN (EUR) ou PIX (BRL) e envia o comprovativo.
CREATE TABLE IF NOT EXISTS orders (
  id SERIAL PRIMARY KEY,
  reference TEXT NOT NULL UNIQUE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan TEXT NOT NULL,
  currency TEXT NOT NULL CHECK (currency IN ('EUR','BRL')),
  amount_cents INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','review','confirmed','rejected','cancelled')),
  provisional_until TEXT,
  proof_sha256 TEXT,
  proof_note TEXT,
  proof_at TEXT,
  flags TEXT NOT NULL DEFAULT '[]',
  ip TEXT,
  decided_at TEXT,
  decided_by INTEGER REFERENCES users(id),
  decision_note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status, created_at);
CREATE INDEX IF NOT EXISTS idx_orders_proof ON orders(proof_sha256);

-- Ficheiro do comprovativo à parte, para as listagens não carregarem os bytes.
CREATE TABLE IF NOT EXISTS order_proofs (
  order_id INTEGER PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
  mime TEXT NOT NULL,
  data BYTEA NOT NULL
);

-- Registo de auditoria de cada passo de um pagamento.
CREATE TABLE IF NOT EXISTS order_events (
  id SERIAL PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  detail TEXT,
  ip TEXT,
  user_agent TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_order_events_order ON order_events(order_id);

-- Eventos Stripe já processados: um webhook repetido pela Stripe nunca é aplicado duas vezes.
CREATE TABLE IF NOT EXISTS stripe_events (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  user_id INTEGER,
  detail TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ===== Funil de prospeção (Encontradas → Escritas → Enviadas → Respostas) =====
CREATE TABLE IF NOT EXISTS funnel_campaigns (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  niche TEXT NOT NULL,
  city TEXT NOT NULL,
  country TEXT NOT NULL DEFAULT 'PT',
  depth TEXT NOT NULL DEFAULT 'normal',
  search_id INTEGER REFERENCES searches(id),
  estado TEXT NOT NULL CHECK (estado IN ('a_correr','concluida','cancelada','erro')),
  request_key TEXT NOT NULL UNIQUE,
  ignoradas INTEGER NOT NULL DEFAULT 0,
  invalidas INTEGER NOT NULL DEFAULT 0,
  com_site INTEGER NOT NULL DEFAULT 0,
  cursor INTEGER NOT NULL DEFAULT 0,
  total INTEGER,
  tentativas INTEGER NOT NULL DEFAULT 0,
  lock_until BIGINT,
  erro TEXT,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_funnel_one_running ON funnel_campaigns(user_id) WHERE estado = 'a_correr';

CREATE TABLE IF NOT EXISTS funnel_leads (
  id SERIAL PRIMARY KEY,
  campanha_id INTEGER NOT NULL REFERENCES funnel_campaigns(id),
  business_id INTEGER NOT NULL UNIQUE REFERENCES businesses(id),
  place_id TEXT NOT NULL UNIQUE,
  telefone_e164 TEXT NOT NULL UNIQUE,
  tipo_tel TEXT NOT NULL CHECK (tipo_tel IN ('movel','fixo')),
  pais TEXT NOT NULL CHECK (pais IN ('PT','BR')),
  site_tipo TEXT NOT NULL CHECK (site_tipo IN ('nenhum','so_redes')),
  etapa TEXT NOT NULL DEFAULT 'encontrada' CHECK (etapa IN ('encontrada','escrita','enviada','respondida')),
  resultado TEXT CHECK (resultado IN ('interessado','reuniao','sem_interesse')),
  mensagem TEXT,
  mensagem_origem TEXT CHECK (mensagem_origem IN ('ia','template','editada')),
  variante INTEGER NOT NULL DEFAULT 0,
  falha_escrita TEXT,
  escrita_lock BIGINT,
  canal TEXT CHECK (canal IN ('whatsapp','chamada')),
  enviada_em BIGINT,
  enviada_por INTEGER REFERENCES users(id),
  respondida_em BIGINT,
  nota TEXT,
  followup_em BIGINT,
  invalido INTEGER NOT NULL DEFAULT 0,
  excluida INTEGER NOT NULL DEFAULT 0,
  atribuida_a INTEGER NOT NULL REFERENCES users(id),
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_funnel_leads_camp ON funnel_leads(campanha_id, etapa);
CREATE INDEX IF NOT EXISTS idx_funnel_leads_owner ON funnel_leads(atribuida_a, etapa);

-- Lista de exclusão: "sem interesse", "não contactar" e números errados nunca voltam a aparecer.
CREATE TABLE IF NOT EXISTS funnel_exclusions (
  key TEXT PRIMARY KEY,
  motivo TEXT NOT NULL,
  lead_id INTEGER,
  created_by INTEGER,
  created_at BIGINT NOT NULL
);

-- Envios (1:1, feitos por uma pessoa): base do limite diário.
CREATE TABLE IF NOT EXISTS funnel_sends (
  id SERIAL PRIMARY KEY,
  lead_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  dia TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('primeira','followup')),
  created_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_funnel_sends_day ON funnel_sends(user_id, dia);

CREATE TABLE IF NOT EXISTS interactions (
  id SERIAL PRIMARY KEY,
  lead_id INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id),
  type TEXT NOT NULL CHECK (type IN ('note','stage','message','assign')),
  content TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`;

/** Colunas acrescentadas depois da 1.ª versão (idempotente). */
const MIGRATIONS = `ALTER TABLE searches ADD COLUMN IF NOT EXISTS country TEXT NOT NULL DEFAULT 'PT';
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS country TEXT NOT NULL DEFAULT 'PT';
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS tenant_id INTEGER;
ALTER TABLE users ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'team';
ALTER TABLE users ADD COLUMN IF NOT EXISTS plan TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS country TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS paid_until TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS provisional_until TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS signup_ip TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS provider TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS provider_ref TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS provider_data TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS provider_started_at TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS paid_at TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS stripe_customer_id TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS stripe_subscription_id TEXT;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS business_status TEXT;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS verified_at TEXT;`;

const SERIAL_TABLES = new Set([
  "users", "searches", "businesses", "leads", "messages", "interactions", "orders", "order_events", "login_attempts",
  "funnel_campaigns", "funnel_leads", "funnel_sends",
]);
const NOW_TS = `to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS')`;

/** Traduz SQL em dialeto SQLite para Postgres. */
export function toPg(sqlIn: string): string {
  let s = sqlIn;
  s = s.replace(/datetime\('now',\s*\?\)/g, `to_char((now() at time zone 'utc') + (?)::interval, 'YYYY-MM-DD HH24:MI:SS')`);
  s = s.replace(/datetime\('now',\s*'([^']+)'\)/g, (_m, i) => `to_char((now() at time zone 'utc') + interval '${i}', 'YYYY-MM-DD HH24:MI:SS')`);
  s = s.replace(/datetime\('now'\)/g, NOW_TS);
  s = s.replace(/date\('now',\s*'([^']+)'\)/g, (_m, i) => `to_char((now() at time zone 'utc') + interval '${i}', 'YYYY-MM-DD')`);
  s = s.replace(/date\('now'\)/g, `to_char(now() at time zone 'utc', 'YYYY-MM-DD')`);
  s = s.replace(/\bdate\(([A-Za-z_][A-Za-z0-9_.]*)\)/g, "substr($1, 1, 10)");
  let ignore = false;
  s = s.replace(/INSERT OR IGNORE INTO/i, () => { ignore = true; return "INSERT INTO"; });
  s = s.replace(/(^|[^A-Za-z_])LIKE\b/g, "$1ILIKE");
  s = s.trim().replace(/;$/, "");
  if (ignore) s += " ON CONFLICT DO NOTHING";
  const ins = s.match(/^INSERT INTO\s+([a-z_]+)/i);
  if (ins && SERIAL_TABLES.has(ins[1].toLowerCase()) && !/\bRETURNING\b/i.test(s)) s += " RETURNING id";
  // ? → $n (ignorando o que está entre aspas simples)
  let out = "", n = 0, q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "'") q = !q;
    out += c === "?" && !q ? `$${++n}` : c;
  }
  return out;
}

type Global = typeof globalThis & { __lrPool?: pg.Pool; __lrReady?: Promise<void> };
const g = globalThis as Global;
const als = new AsyncLocalStorage<pg.PoolClient>();

function makePool(): pg.Pool {
  const raw = process.env.DATABASE_URL || process.env.POSTGRES_URL || process.env.POSTGRES_PRISMA_URL;
  if (!raw) {
    throw new Error("Falta a base de dados: define DATABASE_URL (ligação Postgres, ex.: Supabase) nas variáveis de ambiente.");
  }
  const u = new URL(raw);
  const local = ["localhost", "127.0.0.1", "::1"].includes(u.hostname);
  // O `sslmode` do URL passaria a validar o certificado; a Supabase usa uma CA própria, por isso trata-se à parte.
  u.searchParams.delete("sslmode");
  u.searchParams.delete("supa");
  return new pg.Pool({
    connectionString: u.toString(),
    max: process.env.VERCEL ? 3 : 10,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 10_000,
    ssl: local ? false : { rejectUnauthorized: false },
  });
}

async function init(pool: pg.Pool) {
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    await c.query("SELECT pg_advisory_xact_lock(7243001)"); // vários arranques em simultâneo não colidem
    await c.query(toPg(SCHEMA));
    await c.query(MIGRATIONS);
    await c.query("CREATE INDEX IF NOT EXISTS idx_businesses_tenant ON businesses(tenant_id)");
    await c.query("CREATE INDEX IF NOT EXISTS idx_orders_provider_ref ON orders(provider, provider_ref)");
    await c.query("CREATE INDEX IF NOT EXISTS idx_users_stripe_sub ON users(stripe_subscription_id)");
    await c.query("CREATE INDEX IF NOT EXISTS idx_users_stripe_cus ON users(stripe_customer_id)");
    const email = process.env.OWNER_EMAIL?.trim().toLowerCase();
    if (email) {
      await c.query(
        `INSERT INTO users (name, email, role) VALUES ($1, $2, 'owner') ON CONFLICT (email) DO UPDATE SET role = 'owner', active = 1`,
        [process.env.OWNER_NAME?.trim() || "Dono", email],
      );
    }
    await c.query("COMMIT");
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

export async function db(): Promise<pg.Pool> {
  if (!g.__lrPool) g.__lrPool = makePool();
  if (!g.__lrReady) g.__lrReady = init(g.__lrPool).catch((e) => { g.__lrReady = undefined; throw e; });
  await g.__lrReady;
  return g.__lrPool;
}

export type Row = Record<string, unknown>;
export type InValue = string | number | boolean | null | bigint | Date | Buffer;

async function exec(sql: string, args: InValue[]) {
  const pool = await db();
  return (als.getStore() ?? pool).query(toPg(sql), args as unknown[]);
}

export async function all<T = Row>(sql: string, args: InValue[] = []): Promise<T[]> {
  return (await exec(sql, args)).rows as T[];
}

export async function get<T = Row>(sql: string, args: InValue[] = []): Promise<T | undefined> {
  return (await all<T>(sql, args))[0];
}

export async function run(sql: string, args: InValue[] = []) {
  const res = await exec(sql, args);
  return { lastId: Number(res.rows?.[0]?.id ?? 0), changes: res.rowCount ?? 0 };
}

/** Executa várias instruções numa só transação. As funções all/get/run usam-na automaticamente. */
export async function withTx<T>(fn: () => Promise<T>): Promise<T> {
  if (als.getStore()) return fn();
  const pool = await db();
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    const r = await als.run(c, fn);
    await c.query("COMMIT");
    return r;
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

/** Bloqueio de transação por chave (serializa ações da mesma pessoa, também entre instâncias). */
export async function advisoryLock(key: number) {
  await exec("SELECT pg_advisory_xact_lock(4317, ?)", [key]);
}

export async function batch(stmts: Array<{ sql: string; args: InValue[] }>) {
  if (!stmts.length) return;
  await withTx(async () => { for (const s of stmts) await exec(s.sql, s.args); });
}
