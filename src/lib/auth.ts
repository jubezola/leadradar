import "server-only";
import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { get, run } from "./db";

export type Role = "owner" | "employee";
export type User = {
  id: number;
  name: string;
  email: string;
  role: Role;
  active: number;
  country: string | null;
};

const USER_COLS = "id, name, email, role, active, country";

const COOKIE = "lr_session";
const MAX_FAILURES = 5; // por conta
const MAX_FAILURES_IP = 30; // por IP (vários utilizadores podem partilhar o mesmo IP)
const WINDOW_MIN = 15;
const PENDING_MIN = 5;
const OWNER_SESSION_H = 12;
const EMPLOYEE_SESSION_H = 24 * 7;

// Hash usado quando o e-mail não existe, para o tempo de resposta não revelar se a conta existe.
let dummyHash: string | null = null;
const getDummyHash = () => (dummyHash ??= bcrypt.hashSync(crypto.randomBytes(16).toString("hex"), 12));

const sha256 = (s: string) => crypto.createHash("sha256").update(s).digest("hex");

function ownerHash(n: 1 | 2): string | null {
  const b64 = process.env[`OWNER_PASSWORD_${n}_HASH_B64`];
  if (!b64) return null;
  try {
    return Buffer.from(b64, "base64").toString("utf8");
  } catch {
    return null;
  }
}

function isOwnerEmail(email: string) {
  const owner = process.env.OWNER_EMAIL?.trim().toLowerCase();
  return !!owner && owner === email.trim().toLowerCase();
}

export async function clientIp() {
  const h = await headers();
  return (h.get("x-forwarded-for")?.split(",")[0] || h.get("x-real-ip") || "local").trim();
}

// ---------- limite de tentativas (compensa a ausência de 2FA) ----------

async function failuresFor(key: string): Promise<number> {
  const row = await get<{ n: number }>(
    `SELECT COUNT(*) AS n FROM login_attempts
     WHERE key = ? AND success = 0
       AND created_at > datetime('now', ?)
       AND created_at > COALESCE((SELECT MAX(created_at) FROM login_attempts WHERE key = ? AND success = 1), '')`,
    [key, `-${WINDOW_MIN} minutes`, key],
  );
  return Number(row?.n ?? 0);
}

async function isBlocked(keys: string[]) {
  for (const k of keys) {
    const limit = k.startsWith("ip:") ? MAX_FAILURES_IP : MAX_FAILURES;
    if ((await failuresFor(k)) >= limit) return true;
  }
  return false;
}

async function record(keys: string[], success: boolean) {
  for (const k of keys) await run(`INSERT INTO login_attempts (key, success) VALUES (?, ?)`, [k, success ? 1 : 0]);
}

// ---------- sessões ----------

async function createSession(userId: number, stage: "pending" | "full", hours: number) {
  const token = crypto.randomBytes(32).toString("base64url");
  const expires = new Date(Date.now() + hours * 3600_000);
  await run(`INSERT INTO sessions (id, user_id, stage, expires_at) VALUES (?, ?, ?, ?)`, [
    sha256(token),
    userId,
    stage,
    expires.toISOString(),
  ]);
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires,
  });
}

async function readSession() {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const s = await get<{ id: string; user_id: number; stage: "pending" | "full"; expires_at: string }>(
    `SELECT id, user_id, stage, expires_at FROM sessions WHERE id = ?`,
    [sha256(token)],
  );
  if (!s) return null;
  if (new Date(s.expires_at).getTime() < Date.now()) {
    await run(`DELETE FROM sessions WHERE id = ?`, [s.id]);
    return null;
  }
  return s;
}

export async function destroySession() {
  const s = await readSession();
  if (s) await run(`DELETE FROM sessions WHERE id = ?`, [s.id]);
  (await cookies()).delete(COOKIE);
}

// ---------- login ----------

export type LoginResult =
  | { ok: true; next: "app" | "owner-step2" }
  | { ok: false; error: string };

const GENERIC = "E-mail ou senha incorretos.";
const BLOCKED = `Demasiadas tentativas falhadas. Tente novamente dentro de ${WINDOW_MIN} minutos.`;

export async function loginStep1(emailRaw: string, password: string): Promise<LoginResult> {
  const email = emailRaw.trim().toLowerCase();
  if (!email || !password) return { ok: false, error: "Preencha o e-mail e a senha." };

  const ip = await clientIp();
  const keys = [`email:${email}`, `ip:${ip}`];
  if (await isBlocked(keys)) return { ok: false, error: BLOCKED };

  if (isOwnerEmail(email)) {
    const hash = ownerHash(1);
    if (!hash) return { ok: false, error: "A conta do dono não está configurada. Corra `npm run setup`." };
    if (!(await bcrypt.compare(password, hash))) {
      await record(keys, false);
      return { ok: false, error: GENERIC };
    }
    const owner = await get<User>(`SELECT * FROM users WHERE email = ? AND role = 'owner'`, [email]);
    if (!owner) return { ok: false, error: GENERIC };
    await record(keys, true);
    await createSession(owner.id, "pending", PENDING_MIN / 60);
    return { ok: true, next: "owner-step2" };
  }

  const user = await get<User & { password_hash: string | null }>(
    `SELECT * FROM users WHERE email = ? AND role = 'employee'`,
    [email],
  );
  const valid = await bcrypt.compare(password, user?.password_hash || getDummyHash());
  if (!user || !valid || !user.active) {
    await record(keys, false);
    return { ok: false, error: user && valid && !user.active ? "Esta conta foi desativada." : GENERIC };
  }
  await record(keys, true);
  await createSession(user.id, "full", EMPLOYEE_SESSION_H);
  return { ok: true, next: "app" };
}

export async function loginStep2(password: string): Promise<LoginResult> {
  const s = await readSession();
  if (!s || s.stage !== "pending") {
    return { ok: false, error: "A sessão expirou. Volte a introduzir o e-mail e a primeira senha." };
  }
  const keys = [`owner-step2:${s.user_id}`, `ip:${await clientIp()}`];
  if (await isBlocked(keys)) {
    await destroySession();
    return { ok: false, error: BLOCKED };
  }
  const hash = ownerHash(2);
  const valid = hash ? await bcrypt.compare(password, hash) : false;
  if (!valid) {
    await record(keys, false);
    return { ok: false, error: "Segunda senha incorreta." };
  }
  await record(keys, true);
  // Nova sessão (novo token) em vez de promover a pendente.
  await run(`DELETE FROM sessions WHERE id = ?`, [s.id]);
  await createSession(s.user_id, "full", OWNER_SESSION_H);
  return { ok: true, next: "app" };
}

export async function hasPendingOwnerSession() {
  const s = await readSession();
  return !!s && s.stage === "pending";
}

// ---------- utilizador atual ----------

export const getCurrentUser = cache(async (): Promise<User | null> => {
  const s = await readSession();
  if (!s || s.stage !== "full") return null;
  const u = await get<User>(`SELECT ${USER_COLS} FROM users WHERE id = ?`, [s.user_id]);
  if (!u || !u.active) return null;
  return u;
});

/** Utilizador com sessão válida. */
export async function requireUser(): Promise<User> {
  const u = await getCurrentUser();
  if (!u) redirect("/login");
  return u;
}

/** Qualquer sessão válida, mesmo de um assinante sem acesso . */
export async function requireAccount(): Promise<User> {
  const u = await getCurrentUser();
  if (!u) redirect("/login");
  return u;
}

export async function requireOwner(): Promise<User> {
  const u = await requireUser();
  if (u.role !== "owner") redirect("/app");
  return u;
}

export async function hashPassword(pw: string) {
  return bcrypt.hash(pw, 12);
}

export async function revokeSessionsFor(userId: number) {
  await run(`DELETE FROM sessions WHERE user_id = ?`, [userId]);
}
