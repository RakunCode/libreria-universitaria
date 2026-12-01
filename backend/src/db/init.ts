import { sql } from 'drizzle-orm';
import { db } from './index.js';

const DDL_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS "user" (
    "id" text PRIMARY KEY NOT NULL,
    "name" text NOT NULL,
    "email" text NOT NULL UNIQUE,
    "email_verified" boolean DEFAULT false NOT NULL,
    "image" text,
    "role" text DEFAULT 'student' NOT NULL,
    "student_code" text,
    "is_sanctioned" boolean DEFAULT false NOT NULL,
    "sanction_reason" text,
    "created_at" timestamp DEFAULT now() NOT NULL,
    "updated_at" timestamp DEFAULT now() NOT NULL
  );`,
  `CREATE TABLE IF NOT EXISTS "session" (
    "id" text PRIMARY KEY NOT NULL,
    "expires_at" timestamp NOT NULL,
    "token" text NOT NULL UNIQUE,
    "created_at" timestamp DEFAULT now() NOT NULL,
    "updated_at" timestamp DEFAULT now() NOT NULL,
    "ip_address" text,
    "user_agent" text,
    "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE
  );`,
  `CREATE TABLE IF NOT EXISTS "account" (
    "id" text PRIMARY KEY NOT NULL,
    "account_id" text NOT NULL,
    "provider_id" text NOT NULL,
    "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
    "access_token" text,
    "refresh_token" text,
    "id_token" text,
    "access_token_expires_at" timestamp,
    "refresh_token_expires_at" timestamp,
    "scope" text,
    "password" text,
    "created_at" timestamp DEFAULT now() NOT NULL,
    "updated_at" timestamp DEFAULT now() NOT NULL
  );`,
  `CREATE TABLE IF NOT EXISTS "verification" (
    "id" text PRIMARY KEY NOT NULL,
    "identifier" text NOT NULL,
    "value" text NOT NULL,
    "expires_at" timestamp NOT NULL,
    "created_at" timestamp DEFAULT now(),
    "updated_at" timestamp DEFAULT now()
  );`,
  `CREATE TABLE IF NOT EXISTS "books" (
    "id" text PRIMARY KEY NOT NULL,
    "title" text NOT NULL,
    "author" text NOT NULL,
    "category" text NOT NULL,
    "isbn" text NOT NULL UNIQUE,
    "description" text NOT NULL,
    "cover_image" text NOT NULL,
    "total_stock" integer DEFAULT 1 NOT NULL,
    "available_stock" integer DEFAULT 1 NOT NULL,
    "published_year" integer,
    "publisher" text,
    "created_at" timestamp DEFAULT now() NOT NULL,
    "updated_at" timestamp DEFAULT now() NOT NULL
  );`,
  `CREATE TABLE IF NOT EXISTS "loans" (
    "id" text PRIMARY KEY NOT NULL,
    "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
    "book_id" text NOT NULL REFERENCES "books"("id") ON DELETE CASCADE,
    "status" text DEFAULT 'requested' NOT NULL,
    "requested_at" timestamp DEFAULT now() NOT NULL,
    "delivered_at" timestamp,
    "due_date" timestamp,
    "returned_at" timestamp,
    "loan_period_days" integer DEFAULT 14 NOT NULL,
    "renewal_count" integer DEFAULT 0 NOT NULL,
    "notes" text,
    "created_at" timestamp DEFAULT now() NOT NULL,
    "updated_at" timestamp DEFAULT now() NOT NULL
  );`,
  `CREATE TABLE IF NOT EXISTS "wishlists" (
    "id" text PRIMARY KEY NOT NULL,
    "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
    "book_id" text NOT NULL REFERENCES "books"("id") ON DELETE CASCADE,
    "created_at" timestamp DEFAULT now() NOT NULL
  );`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "wishlists_user_book_idx" ON "wishlists" ("user_id", "book_id");`,
  `CREATE TABLE IF NOT EXISTS "reviews" (
    "id" text PRIMARY KEY NOT NULL,
    "user_id" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
    "book_id" text NOT NULL REFERENCES "books"("id") ON DELETE CASCADE,
    "rating" integer NOT NULL,
    "comment" text NOT NULL,
    "created_at" timestamp DEFAULT now() NOT NULL,
    "updated_at" timestamp DEFAULT now() NOT NULL
  );`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "reviews_user_book_idx" ON "reviews" ("user_id", "book_id");`,
];

let initialized = false;

export async function initializeDatabase(_options: { seedIfEmpty?: boolean } = { seedIfEmpty: false }): Promise<void> {
  if (!initialized) {
    for (const statement of DDL_STATEMENTS) {
      await db.execute(sql.raw(statement));
    }
    initialized = true;
  }
}
