import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import { PGlite } from '@electric-sql/pglite';
import { drizzle as drizzlePg } from 'drizzle-orm/node-postgres';
import { drizzle as drizzlePglite, type PgliteDatabase } from 'drizzle-orm/pglite';
import { schema } from './schema.js';

const isTest = process.env.NODE_ENV === 'test';
const usePglite = isTest || process.env.USE_PGLITE !== 'false';

let dbInstance: PgliteDatabase<typeof schema>;
let pgliteClient: PGlite | null = null;
let pgPool: pg.Pool | null = null;

if (usePglite) {
  if (isTest) {
    pgliteClient = new PGlite();
  } else {
    const dataDir = path.resolve(process.cwd(), process.env.PGLITE_DATA_DIR || './data/pglite');
    fs.mkdirSync(dataDir, { recursive: true });
    pgliteClient = new PGlite(dataDir);
  }
  dbInstance = drizzlePglite(pgliteClient, { schema });
} else {
  const connectionString =
    process.env.DATABASE_URL ||
    'postgresql://postgres:postgres@localhost:5432/libreria_universitaria';
  pgPool = new pg.Pool({ connectionString });
  dbInstance = drizzlePg(pgPool, { schema }) as unknown as PgliteDatabase<typeof schema>;
}

export const db = dbInstance;
export { pgliteClient, pgPool };
