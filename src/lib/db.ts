import "server-only";
import { createClient, type Client, type InValue } from "@libsql/client";
import fs from "node:fs";
import path from "node:path";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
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
  id INTEGER PRIMARY KEY AUTOINCREMENT,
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
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  niche TEXT NOT NULL,
  city TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('google','demo')),
  result_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS businesses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  place_id TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  address TEXT,
  city TEXT,
  niche TEXT,
  phone TEXT,
  website TEXT,
  rating REAL,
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
  id INTEGER PRIMARY KEY AUTOINCREMENT,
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
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_id INTEGER NOT NULL UNIQUE REFERENCES businesses(id) ON DELETE CASCADE,
  assigned_to INTEGER REFERENCES users(id),
  stage TEXT NOT NULL CHECK (stage IN ('contactado','respondeu','reuniao','proposta','ganho','perdido')),
  next_followup TEXT,
  deal_value REAL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Vendas de assinaturas: o cliente paga por IBAN (EUR) ou PIX (BRL) e envia o comprovativo.
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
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
  data BLOB NOT NULL
);

-- Registo de auditoria de cada passo de um pagamento.
CREATE TABLE IF NOT EXISTS order_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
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
  id INTEGER PRIMARY KEY AUTOINCREMENT,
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
  lock_until INTEGER,
  erro TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_funnel_one_running ON funnel_campaigns(user_id) WHERE estado = 'a_correr';

CREATE TABLE IF NOT EXISTS funnel_leads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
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
  escrita_lock INTEGER,
  canal TEXT CHECK (canal IN ('whatsapp','chamada')),
  enviada_em INTEGER,
  enviada_por INTEGER REFERENCES users(id),
  respondida_em INTEGER,
  nota TEXT,
  followup_em INTEGER,
  invalido INTEGER NOT NULL DEFAULT 0,
  excluida INTEGER NOT NULL DEFAULT 0,
  atribuida_a INTEGER NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_funnel_leads_camp ON funnel_leads(campanha_id, etapa);
CREATE INDEX IF NOT EXISTS idx_funnel_leads_owner ON funnel_leads(atribuida_a, etapa);

-- Lista de exclusão: "sem interesse", "não contactar" e números errados nunca voltam a aparecer.
CREATE TABLE IF NOT EXISTS funnel_exclusions (
  key TEXT PRIMARY KEY,
  motivo TEXT NOT NULL,
  lead_id INTEGER,
  created_by INTEGER,
  created_at INTEGER NOT NULL
);

-- Envios (1:1, feitos por uma pessoa): base do limite diário.
CREATE TABLE IF NOT EXISTS funnel_sends (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  dia TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('primeira','followup')),
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_funnel_sends_day ON funnel_sends(user_id, dia);

CREATE TABLE IF NOT EXISTS interactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id),
  type TEXT NOT NULL CHECK (type IN ('note','stage','message','assign')),
  content TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`;

type Global = typeof globalThis & {
  __leadradarDb?: Client;
  __leadradarReady?: Promise<void>;
};
const g = globalThis as Global;

function makeClient(): Client {
  // Na Vercel, a integração Turso define TURSO_DATABASE_URL / TURSO_AUTH_TOKEN.
  // Sem BD configurada na Vercel (sistema de ficheiros só de leitura), usa /tmp: dados TEMPORÁRIOS (a UI avisa).
  const url = process.env.TURSO_DATABASE_URL || process.env.DATABASE_URL || (process.env.VERCEL ? "file:/tmp/leadradar-funil.db" : "file:data/leadradar.db");
  if (url.startsWith("file:")) {
    const file = url.slice("file:".length);
    fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  }
  return createClient({
    url,
    authToken: process.env.TURSO_AUTH_TOKEN || process.env.DATABASE_AUTH_TOKEN || undefined,
  });
}

/** Colunas acrescentadas depois da 1.ª versão (o SQLite não tem "ADD COLUMN IF NOT EXISTS"). */
const MIGRATIONS: Array<{ table: string; column: string; ddl: string }> = [
  { table: "searches", column: "country", ddl: "ALTER TABLE searches ADD COLUMN country TEXT NOT NULL DEFAULT 'PT'" },
  { table: "businesses", column: "country", ddl: "ALTER TABLE businesses ADD COLUMN country TEXT NOT NULL DEFAULT 'PT'" },
  // Empresas encontradas por um assinante ficam só dele (NULL = dono e equipa).
  { table: "businesses", column: "tenant_id", ddl: "ALTER TABLE businesses ADD COLUMN tenant_id INTEGER" },
  // Assinantes: contas 'employee' com kind = 'customer', isoladas da equipa do dono.
  { table: "users", column: "kind", ddl: "ALTER TABLE users ADD COLUMN kind TEXT NOT NULL DEFAULT 'team'" },
  { table: "users", column: "plan", ddl: "ALTER TABLE users ADD COLUMN plan TEXT" },
  { table: "users", column: "country", ddl: "ALTER TABLE users ADD COLUMN country TEXT" },
  { table: "users", column: "paid_until", ddl: "ALTER TABLE users ADD COLUMN paid_until TEXT" },
  { table: "users", column: "provisional_until", ddl: "ALTER TABLE users ADD COLUMN provisional_until TEXT" },
  { table: "users", column: "signup_ip", ddl: "ALTER TABLE users ADD COLUMN signup_ip TEXT" },
  // Pagamento automático: 'mbway' (ifthenpay) ou 'mercadopago' (PIX). NULL = manual (IBAN/PIX com comprovativo).
  { table: "orders", column: "provider", ddl: "ALTER TABLE orders ADD COLUMN provider TEXT" },
  { table: "orders", column: "provider_ref", ddl: "ALTER TABLE orders ADD COLUMN provider_ref TEXT" },
  { table: "orders", column: "provider_data", ddl: "ALTER TABLE orders ADD COLUMN provider_data TEXT" },
  { table: "orders", column: "provider_started_at", ddl: "ALTER TABLE orders ADD COLUMN provider_started_at TEXT" },
  { table: "orders", column: "paid_at", ddl: "ALTER TABLE orders ADD COLUMN paid_at TEXT" },
  // Stripe (assinatura com renovação automática)
  { table: "users", column: "stripe_customer_id", ddl: "ALTER TABLE users ADD COLUMN stripe_customer_id TEXT" },
  { table: "users", column: "stripe_subscription_id", ddl: "ALTER TABLE users ADD COLUMN stripe_subscription_id TEXT" },
  // Re-verificação dos contactos: estado da empresa na Google e quando foi confirmado pela última vez.
  { table: "businesses", column: "business_status", ddl: "ALTER TABLE businesses ADD COLUMN business_status TEXT" },
  { table: "businesses", column: "verified_at", ddl: "ALTER TABLE businesses ADD COLUMN verified_at TEXT" },
];

async function migrate(client: Client) {
  for (const m of MIGRATIONS) {
    const cols = await client.execute(`PRAGMA table_info(${m.table})`);
    if (!cols.rows.some((r) => r.name === m.column)) await client.execute(m.ddl);
  }
}

async function init(client: Client) {
  await client.execute("PRAGMA foreign_keys = ON");
  await client.executeMultiple(SCHEMA);
  await migrate(client);
  await client.execute("CREATE INDEX IF NOT EXISTS idx_businesses_tenant ON businesses(tenant_id)");
  await client.execute("CREATE INDEX IF NOT EXISTS idx_orders_provider_ref ON orders(provider, provider_ref)");
  await client.execute("CREATE INDEX IF NOT EXISTS idx_users_stripe_sub ON users(stripe_subscription_id)");
  await client.execute("CREATE INDEX IF NOT EXISTS idx_users_stripe_cus ON users(stripe_customer_id)");
  await ensureOwner(client);
}

/** Garante que existe a linha do dono (as senhas ficam fora da BD, em variáveis de ambiente). */
async function ensureOwner(client: Client) {
  const email = process.env.OWNER_EMAIL?.trim();
  if (!email) return;
  const name = process.env.OWNER_NAME?.trim() || "Dono";
  await client.execute({
    sql: `INSERT INTO users (name, email, role) VALUES (?, ?, 'owner')
          ON CONFLICT(email) DO UPDATE SET role = 'owner', active = 1`,
    args: [name, email],
  });
}

/** true quando a BD vive em /tmp (Vercel sem Turso): os dados perdem-se quando o servidor recicla. */
export const isTemporaryDb = () => !process.env.TURSO_DATABASE_URL && !process.env.DATABASE_URL && !!process.env.VERCEL;

export async function db(): Promise<Client> {
  if (!g.__leadradarDb) g.__leadradarDb = makeClient();
  if (!g.__leadradarReady) g.__leadradarReady = init(g.__leadradarDb);
  await g.__leadradarReady;
  return g.__leadradarDb;
}

export type Row = Record<string, unknown>;

export async function all<T = Row>(sql: string, args: InValue[] = []): Promise<T[]> {
  const res = await (await db()).execute({ sql, args });
  return res.rows.map((r) => ({ ...r }) as T);
}

export async function get<T = Row>(sql: string, args: InValue[] = []): Promise<T | undefined> {
  const rows = await all<T>(sql, args);
  return rows[0];
}

export async function run(sql: string, args: InValue[] = []) {
  const res = await (await db()).execute({ sql, args });
  return { lastId: Number(res.lastInsertRowid ?? 0), changes: res.rowsAffected };
}

/** Várias escritas num só pedido à base de dados (importante com uma BD remota, como a Turso). */
export async function batch(stmts: Array<{ sql: string; args: InValue[] }>) {
  if (!stmts.length) return;
  await (await db()).batch(stmts, "write");
}
