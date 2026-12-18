import { promises as fs } from "node:fs";
import path from "node:path";
import { createSeed } from "./samples";
import type { DB } from "./types";

/**
 * 저장소 추상화
 * - DATABASE_URL이 있으면 Postgres (Vercel 배포용: Neon / Supabase / Vercel Postgres 등)
 *   테이블 ellis_state(id text primary key, data jsonb) 한 행에 전체 상태를 저장하고
 *   SELECT ... FOR UPDATE 로 동시 수정을 직렬화합니다.
 * - 없으면 로컬 JSON 파일 (data/ellis-db.json 또는 ELLIS_DATA_FILE)
 * - Vercel에서 DATABASE_URL 없이 실행되면 /tmp 파일 (인스턴스가 바뀌면 사라짐 → 화면에 경고 표시)
 */

export type StoreKind = "postgres" | "file" | "tmp";

export interface Store {
  kind: StoreKind;
  read(): Promise<DB>;
  transact<T>(fn: (db: DB) => T | Promise<T>): Promise<T>;
  reset(): Promise<void>;
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/* ------------------------------ 파일 저장소 ------------------------------ */

export function createFileStore(file: string, kind: StoreKind = "file"): Store {
  let queue: Promise<unknown> = Promise.resolve();
  let cache: DB | null = null;

  async function load(): Promise<DB> {
    if (cache) return cache;
    try {
      cache = JSON.parse(await fs.readFile(file, "utf8")) as DB;
    } catch {
      cache = createSeed();
      await save(cache);
    }
    return cache;
  }

  async function save(db: DB) {
    await fs.mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(db, null, 1), "utf8");
    await fs.rename(tmp, file);
    cache = db;
  }

  function enqueue<T>(job: () => Promise<T>): Promise<T> {
    const run = queue.then(job, job);
    queue = run.catch(() => undefined);
    return run;
  }

  return {
    kind,
    read: () => enqueue(async () => clone(await load())),
    transact: <T>(fn: (db: DB) => T | Promise<T>) =>
      enqueue(async () => {
        const db = clone(await load());
        const result = await fn(db);
        await save(db);
        return result;
      }),
    reset: () =>
      enqueue(async () => {
        await save(createSeed());
      }),
  };
}

/* ---------------------------- Postgres 저장소 ---------------------------- */

interface PgClient {
  query(sql: string, params?: unknown[]): Promise<{ rows: { data: DB }[] }>;
  release(): void;
}
interface PgPool {
  connect(): Promise<PgClient>;
  query(sql: string, params?: unknown[]): Promise<{ rows: { data: DB }[] }>;
}

const ROW_ID = "main";

export function createPostgresStore(connectionString: string, poolFactory?: () => Promise<PgPool>): Store {
  let poolPromise: Promise<PgPool> | null = null;

  async function pool(): Promise<PgPool> {
    if (!poolPromise) {
      poolPromise = (async () => {
        let p: PgPool;
        if (poolFactory) p = await poolFactory();
        else {
          const pg = await import("pg");
          const Pool = (pg.default?.Pool ?? (pg as unknown as { Pool: typeof pg.Pool }).Pool) as typeof pg.Pool;
          const ssl = /sslmode=require|neon\.tech|supabase|vercel-storage/i.test(connectionString)
            ? { rejectUnauthorized: false }
            : undefined;
          p = new Pool({ connectionString, max: 3, ssl }) as unknown as PgPool;
        }
        await p.query(
          "CREATE TABLE IF NOT EXISTS ellis_state (id text PRIMARY KEY, data jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now())",
        );
        await p.query("INSERT INTO ellis_state (id, data) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING", [
          ROW_ID,
          JSON.stringify(createSeed()),
        ]);
        return p;
      })();
      poolPromise.catch(() => {
        poolPromise = null;
      });
    }
    return poolPromise;
  }

  return {
    kind: "postgres",
    async read() {
      const p = await pool();
      const r = await p.query("SELECT data FROM ellis_state WHERE id = $1", [ROW_ID]);
      return r.rows[0].data;
    },
    async transact<T>(fn: (db: DB) => T | Promise<T>) {
      const p = await pool();
      const client = await p.connect();
      try {
        await client.query("BEGIN");
        const r = await client.query("SELECT data FROM ellis_state WHERE id = $1 FOR UPDATE", [ROW_ID]);
        const db = r.rows[0].data;
        const result = await fn(db);
        await client.query("UPDATE ellis_state SET data = $2, updated_at = now() WHERE id = $1", [
          ROW_ID,
          JSON.stringify(db),
        ]);
        await client.query("COMMIT");
        return result;
      } catch (err) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw err;
      } finally {
        client.release();
      }
    },
    async reset() {
      const p = await pool();
      await p.query("UPDATE ellis_state SET data = $2, updated_at = now() WHERE id = $1", [
        ROW_ID,
        JSON.stringify(createSeed()),
      ]);
    },
  };
}

/* ------------------------------- 선택 ------------------------------- */

const g = globalThis as unknown as { __ellisStore?: Store };

export function getStore(): Store {
  if (g.__ellisStore) return g.__ellisStore;
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (url) g.__ellisStore = createPostgresStore(url);
  else if (process.env.ELLIS_DATA_FILE) g.__ellisStore = createFileStore(process.env.ELLIS_DATA_FILE);
  else if (process.env.VERCEL) g.__ellisStore = createFileStore("/tmp/ellis-db.json", "tmp");
  else g.__ellisStore = createFileStore(path.join(process.cwd(), "data", "ellis-db.json"));
  return g.__ellisStore;
}

/** 테스트용 */
export function setStore(store: Store | undefined) {
  g.__ellisStore = store;
}
