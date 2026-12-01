import 'dotenv/config';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { db } from '../db/index.js';
import { schema } from '../db/schema.js';

export const auth = betterAuth({
  baseURL: process.env.BETTER_AUTH_URL || 'http://localhost:4000',
  secret:
    process.env.BETTER_AUTH_SECRET ||
    'libreria-universitaria-super-secret-key-2026-secure-auth-token-998877',
  database: drizzleAdapter(db, {
    provider: 'pg',
    schema,
  }),
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 6,
  },
  trustedOrigins: [
    'http://localhost:4321',
    'http://localhost:4000',
    'http://127.0.0.1:4321',
    'http://127.0.0.1:4000',
    ...(process.env.FRONTEND_URL ? [process.env.FRONTEND_URL] : []),
  ],
  user: {
    additionalFields: {
      role: {
        type: 'string',
        required: false,
        defaultValue: 'student',
        input: false,
      },
      studentCode: {
        type: 'string',
        required: false,
        input: true,
      },
      isSanctioned: {
        type: 'boolean',
        required: false,
        defaultValue: false,
        input: false,
      },
      sanctionReason: {
        type: 'string',
        required: false,
        input: false,
      },
    },
  },
});
