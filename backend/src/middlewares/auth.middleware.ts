import type { Request, Response, NextFunction } from 'express';
import { fromNodeHeaders } from 'better-auth/node';
import { and, eq, gt } from 'drizzle-orm';
import { db } from '../db/index.js';
import { session, user } from '../db/schema.js';
import { auth } from '../lib/auth.js';
import { AppError } from '../errors/AppError.js';

export interface AuthenticatedUser {
  id: string;
  name: string;
  email: string;
  role: 'student' | 'admin';
  studentCode: string | null;
  image: string | null;
  isSanctioned: boolean;
  sanctionReason: string | null;
  createdAt: Date;
}

declare global {
  namespace Express {
    interface Request {
      authUser?: AuthenticatedUser;
      sessionToken?: string;
    }
  }
}

export async function resolveAuthenticatedUser(
  req: Request
): Promise<{ user: AuthenticatedUser; token: string } | null> {
  const now = new Date();

  // 1. Check Authorization: Bearer <token> header first (cross-port SPA / API token support)
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const bearerToken = authHeader.slice(7).trim();
    if (bearerToken) {
      const sessionRows = await db
        .select({
          sessionToken: session.token,
          userRecord: user,
        })
        .from(session)
        .innerJoin(user, eq(session.userId, user.id))
        .where(and(eq(session.token, bearerToken), gt(session.expiresAt, now)))
        .limit(1);

      const match = sessionRows[0];
      if (match) {
        return {
          token: match.sessionToken,
          user: {
            id: match.userRecord.id,
            name: match.userRecord.name,
            email: match.userRecord.email,
            role: match.userRecord.role === 'admin' ? 'admin' : 'student',
            studentCode: match.userRecord.studentCode,
            image: match.userRecord.image,
            isSanctioned: match.userRecord.isSanctioned,
            sanctionReason: match.userRecord.sanctionReason,
            createdAt: match.userRecord.createdAt,
          },
        };
      }
    }
  }

  // 2. Fallback to Better Auth session cookie / headers
  try {
    const betterAuthSession = await auth.api.getSession({
      headers: fromNodeHeaders(req.headers),
    });

    if (betterAuthSession?.user?.id) {
      const userRows = await db
        .select()
        .from(user)
        .where(eq(user.id, betterAuthSession.user.id))
        .limit(1);

      const u = userRows[0];
      if (u) {
        return {
          token: betterAuthSession.session.token,
          user: {
            id: u.id,
            name: u.name,
            email: u.email,
            role: u.role === 'admin' ? 'admin' : 'student',
            studentCode: u.studentCode,
            image: u.image,
            isSanctioned: u.isSanctioned,
            sanctionReason: u.sanctionReason,
            createdAt: u.createdAt,
          },
        };
      }
    }
  } catch {
    // Ignore session parsing errors and return null
  }

  return null;
}

export async function requireAuth(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  const resolved = await resolveAuthenticatedUser(req);
  if (!resolved) {
    throw AppError.unauthorized('Debes iniciar sesión para realizar esta acción.');
  }
  req.authUser = resolved.user;
  req.sessionToken = resolved.token;
  next();
}

export async function optionalAuth(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  const resolved = await resolveAuthenticatedUser(req);
  if (resolved) {
    req.authUser = resolved.user;
    req.sessionToken = resolved.token;
  }
  next();
}

export async function requireAdmin(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  const resolved = await resolveAuthenticatedUser(req);
  if (!resolved) {
    throw AppError.unauthorized('Debes iniciar sesión para realizar esta acción.');
  }
  if (resolved.user.role !== 'admin') {
    throw AppError.forbidden(
      'Acceso denegado: esta operación requiere permisos de Administrador / Personal de Biblioteca.'
    );
  }
  req.authUser = resolved.user;
  req.sessionToken = resolved.token;
  next();
}
