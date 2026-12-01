import type { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';
import { AppError, type ErrorCode, type ErrorDetail } from '../errors/AppError.js';

export function notFoundHandler(req: Request, _res: Response, next: NextFunction): void {
  next(
    AppError.notFound(
      `El endpoint solicitado no existe: ${req.method} ${req.originalUrl}`
    )
  );
}

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction
): void {
  const timestamp = new Date().toISOString();
  const path = req.originalUrl || req.url;

  // 1. Handle AppError (Domain & Business Logic errors)
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      success: false,
      error: {
        code: err.code,
        message: err.message,
        statusCode: err.statusCode,
        ...(err.details && err.details.length > 0 ? { details: err.details } : {}),
        timestamp,
        path,
      },
    });
    return;
  }

  // 2. Handle ZodError (Schema validation errors)
  if (err instanceof ZodError || (err && typeof err === 'object' && 'issues' in err && Array.isArray((err as { issues: unknown[] }).issues))) {
    const zodIssues = (err as { issues: Array<{ path: PropertyKey[]; message: string }> }).issues;
    const details: ErrorDetail[] = zodIssues.map((issue) => ({
      field: issue.path.map(String).join('.') || 'body',
      message: issue.message,
    }));

    const firstMessage = details[0]?.message || 'Los datos enviados no cumplen con el formato requerido.';

    res.status(400).json({
      success: false,
      error: {
        code: 'VALIDATION_ERROR' satisfies ErrorCode,
        message: `Error de validación: ${firstMessage}`,
        statusCode: 400,
        details,
        timestamp,
        path,
      },
    });
    return;
  }

  // 3. Handle Better Auth APIError or similar status-bearing errors
  if (
    err &&
    typeof err === 'object' &&
    ('status' in err || 'statusCode' in err) &&
    'message' in err
  ) {
    const rawStatus =
      typeof (err as { statusCode?: unknown }).statusCode === 'number'
        ? (err as { statusCode: number }).statusCode
        : typeof (err as { status?: unknown }).status === 'number'
        ? (err as { status: number }).status
        : 400;

    const statusCode = rawStatus >= 400 && rawStatus < 600 ? rawStatus : 400;
    const message = String((err as { message: unknown }).message || 'Error en la solicitud de autenticación.');
    const code: ErrorCode =
      statusCode === 401
        ? 'UNAUTHORIZED'
        : statusCode === 403
        ? 'FORBIDDEN'
        : statusCode === 404
        ? 'NOT_FOUND'
        : 'BAD_REQUEST';

    res.status(statusCode).json({
      success: false,
      error: {
        code,
        message,
        statusCode,
        timestamp,
        path,
      },
    });
    return;
  }

  // 4. Handle PostgreSQL / Drizzle Database Constraint Errors
  if (err && typeof err === 'object') {
    const pgCode =
      (err as { code?: string; cause?: { code?: string } }).code ||
      (err as { cause?: { code?: string } }).cause?.code;
    const pgDetail =
      (err as { detail?: string; cause?: { detail?: string } }).detail ||
      (err as { cause?: { detail?: string } }).cause?.detail ||
      '';
    const pgMessage =
      (err as { message?: string }).message || '';

    if (pgCode === '23505') {
      if (pgDetail.includes('isbn') || pgMessage.includes('isbn')) {
        res.status(409).json({
          success: false,
          error: {
            code: 'DUPLICATE_ISBN' satisfies ErrorCode,
            message: 'Ya existe un libro registrado en el catálogo con este código ISBN.',
            statusCode: 409,
            timestamp,
            path,
          },
        });
        return;
      }
      if (pgDetail.includes('reviews') || pgMessage.includes('reviews')) {
        res.status(409).json({
          success: false,
          error: {
            code: 'DUPLICATE_REVIEW' satisfies ErrorCode,
            message: 'Ya has publicado una reseña para este libro.',
            statusCode: 409,
            timestamp,
            path,
          },
        });
        return;
      }
      res.status(409).json({
        success: false,
        error: {
          code: 'CONFLICT' satisfies ErrorCode,
          message: 'El registro ya existe o viola una restricción de unicidad.',
          statusCode: 409,
          timestamp,
          path,
        },
      });
      return;
    }

    if (pgCode === '23503') {
      res.status(400).json({
        success: false,
        error: {
          code: 'BAD_REQUEST' satisfies ErrorCode,
          message: 'Referencia inválida: el recurso relacionado no existe o tiene registros dependientes.',
          statusCode: 400,
          timestamp,
          path,
        },
      });
      return;
    }

    if (pgCode === '22P02') {
      res.status(400).json({
        success: false,
        error: {
          code: 'BAD_REQUEST' satisfies ErrorCode,
          message: 'Formato de identificador o parámetro inválido.',
          statusCode: 400,
          timestamp,
          path,
        },
      });
      return;
    }
  }

  // 5. Fallback for unexpected internal errors
  console.error('[UnhandledException]', {
    path,
    method: req.method,
    error: err instanceof Error ? { message: err.message, stack: err.stack } : err,
  });

  res.status(500).json({
    success: false,
    error: {
      code: 'INTERNAL_SERVER_ERROR' satisfies ErrorCode,
      message:
        err instanceof Error && process.env.NODE_ENV !== 'production'
          ? err.message
          : 'Ocurrió un error interno inesperado en el servidor.',
      statusCode: 500,
      timestamp,
      path,
    },
  });
}
