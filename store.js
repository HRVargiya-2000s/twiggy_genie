import pg from "pg";
import {
  randomBytes,
  createHash,
  scrypt as derive,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";
const scrypt = promisify(derive);
export const id = () => randomBytes(32).toString("hex");
const hash = (x) => createHash("sha256").update(x).digest("hex");
let ready;
async function connect() {
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!url && process.env.VERCEL) throw Error("Database missing");
  const db = url
    ? new pg.Pool({ connectionString: url, max: 3 })
    : new (await import("@electric-sql/pglite")).PGlite(
        process.env.TEST_DB ? "memory://" : ".localdb",
      );
  await db.query(
    "CREATE TABLE IF NOT EXISTS customers (uid text primary key,email text unique,salt text,secret text,state jsonb not null,revision int default 0)",
  );
  await db.query(
    "CREATE TABLE IF NOT EXISTS sessions (digest text primary key,uid text references customers,expires bigint not null)",
  );
  return db;
}
async function query(sql, ...args) {
  const db = await (ready ??= connect());
  return (await db.query(sql, args)).rows[0];
}
export class Problem extends Error {}
export function check(ok, msg) {
  if (!ok) throw new Problem(msg);
}
export async function session(profile, email, password) {
  let uid = id();
  if (profile) {
    const salt = id(),
      secret = email
        ? (await scrypt(password, salt, 64)).toString("hex")
        : null;
    check(
      await query(
        "INSERT INTO customers(uid,email,salt,secret,state) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING uid",
        uid,
        email ?? null,
        salt,
        secret,
        JSON.stringify({ profile, items: [], orders: [] }),
      ),
      "Email already registered.",
    );
  } else {
    const row = await query(
      "SELECT uid,salt,secret FROM customers WHERE email=$1",
      email,
    );
    const bytes = await scrypt(password, row?.salt || id(), 64);
    check(
      row && timingSafeEqual(bytes, Buffer.from(row.secret, "hex")),
      "Invalid login.",
    );
    uid = row.uid;
  }
  const token = id();
  await query(
    "INSERT INTO sessions VALUES($1,$2,$3)",
    hash(token),
    uid,
    Date.now() + 86400000,
  );
  return { token };
}
export const logout = (t) =>
  query("DELETE FROM sessions WHERE digest=$1", hash(t));
export const load = (t) =>
  query(
    "SELECT c.uid,c.state,c.revision FROM customers c JOIN sessions s ON c.uid=s.uid WHERE digest=$1 AND expires>$2",
    hash(t),
    Date.now(),
  );
export async function save(row) {
  check(
    await query(
      "UPDATE customers SET state=$1, revision=revision+1 WHERE uid=$2 AND revision=$3 RETURNING uid",
      JSON.stringify(row.state),
      row.uid,
      row.revision,
    ),
    "Cart changed. Please review it again.",
  );
  row.revision++;
}
