import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { db } from '../db/index.js';
import { books, loans } from '../db/schema.js';
import { AppError } from '../errors/AppError.js';
import { requireAuth } from '../middlewares/auth.middleware.js';
import { syncUserSanctions } from '../services/sanction.service.js';
import { formatLoanDTO } from '../utils/dto.js';

const router = Router();

const requestLoanSchema = z.object({
  bookId: z
    .string({ message: 'El identificador del libro (bookId) es obligatorio.' })
    .trim()
    .min(1, 'Debes indicar el libro que deseas solicitar.'),
  loanPeriodDays: z.coerce
    .number()
    .int()
    .refine((v) => v === 7 || v === 14, {
      message: 'El periodo de préstamo debe ser de 7 o 14 días.',
    })
    .optional(),
  notes: z.string().trim().max(300).optional(),
});

// GET /api/loans/my
router.get('/my', requireAuth, async (req, res) => {
  const userId = req.authUser!.id;
  const statusFilter = String(req.query.status || 'all').trim().toLowerCase();

  // Sincronizar mora y sanciones automáticamente antes de listar
  const syncStats = await syncUserSanctions(userId);

  const rows = await db
    .select({
      loan: loans,
      book: books,
    })
    .from(loans)
    .innerJoin(books, eq(loans.bookId, books.id))
    .where(eq(loans.userId, userId))
    .orderBy(desc(loans.requestedAt));

  let formatted = rows.map((r) =>
    formatLoanDTO(r.loan, {
      userIsSanctioned: syncStats.isSanctioned,
      book: {
        id: r.book.id,
        title: r.book.title,
        author: r.book.author,
        isbn: r.book.isbn,
        coverImage: r.book.coverImage,
        category: r.book.category,
        availableStock: r.book.availableStock,
      },
    })
  );

  if (
    statusFilter &&
    statusFilter !== 'all' &&
    ['requested', 'active', 'overdue', 'returned', 'cancelled'].includes(statusFilter)
  ) {
    formatted = formatted.filter((l) => l.status === statusFilter);
  }

  res.status(200).json({
    success: true,
    message: 'Préstamos del usuario obtenidos exitosamente.',
    data: formatted,
    summary: {
      activeCount: syncStats.activeCount,
      requestedCount: syncStats.requestedCount,
      overdueCount: syncStats.overdueCount,
      returnedCount: syncStats.returnedCount,
      openTotalCount:
        syncStats.activeCount + syncStats.requestedCount + syncStats.overdueCount,
      maxAllowed: 3,
      isSanctioned: syncStats.isSanctioned,
      sanctionReason: syncStats.sanctionReason,
    },
  });
});

// POST /api/loans/request
router.post('/request', requireAuth, async (req, res) => {
  const userId = req.authUser!.id;
  const parsed = requestLoanSchema.parse(req.body);

  // 1. Sincronizar mora y sanciones del estudiante (Módulo 5)
  const syncStats = await syncUserSanctions(userId);

  // 2. Restricción por bloqueo: usuario sancionado no puede pedir nuevos libros
  if (syncStats.isSanctioned) {
    throw AppError.userSanctioned();
  }

  // 3. Verificar que el libro exista
  const bookRows = await db
    .select()
    .from(books)
    .where(eq(books.id, parsed.bookId))
    .limit(1);
  const targetBook = bookRows[0];
  if (!targetBook) {
    throw AppError.notFound('El libro solicitado no existe en el catálogo.');
  }

  // 4. Unicidad de préstamo: no puede solicitar dos ejemplares del mismo libro simultáneamente
  const existingSameBook = await db
    .select({ id: loans.id })
    .from(loans)
    .where(
      and(
        eq(loans.userId, userId),
        eq(loans.bookId, parsed.bookId),
        inArray(loans.status, ['requested', 'active', 'overdue'])
      )
    )
    .limit(1);

  if (existingSameBook.length > 0) {
    throw AppError.duplicateBookLoan();
  }

  // 5. Límite de préstamos simultáneos: máximo 3 libros abiertos (requested, active, overdue)
  const currentOpenLoans =
    syncStats.requestedCount + syncStats.activeCount + syncStats.overdueCount;
  if (currentOpenLoans >= 3) {
    throw AppError.maxSimultaneousLoans();
  }

  // 6. Verificar disponibilidad de stock en catálogo
  if (targetBook.availableStock <= 0) {
    throw AppError.bookOutOfStock();
  }

  const now = new Date();
  const newLoan = {
    id: `loan-${crypto.randomUUID().slice(0, 8)}`,
    userId,
    bookId: targetBook.id,
    status: 'requested',
    requestedAt: now,
    deliveredAt: null,
    dueDate: null,
    returnedAt: null,
    loanPeriodDays: parsed.loanPeriodDays ?? 14,
    renewalCount: 0,
    notes: parsed.notes ?? null,
    createdAt: now,
    updatedAt: now,
  };

  await db.insert(loans).values(newLoan);

  res.status(201).json({
    success: true,
    message:
      'Solicitud de préstamo registrada exitosamente. Acércate al mostrador de biblioteca para retirar tu ejemplar.',
    data: formatLoanDTO(newLoan, {
      userIsSanctioned: false,
      book: {
        id: targetBook.id,
        title: targetBook.title,
        author: targetBook.author,
        isbn: targetBook.isbn,
        coverImage: targetBook.coverImage,
        category: targetBook.category,
        availableStock: targetBook.availableStock,
      },
    }),
  });
});

// POST /api/loans/:id/renew
router.post('/:id/renew', requireAuth, async (req, res) => {
  const loanId = String(req.params.id);
  const userId = req.authUser!.id;
  const isAdmin = req.authUser!.role === 'admin';

  const loanRows = await db
    .select({
      loan: loans,
      book: books,
    })
    .from(loans)
    .innerJoin(books, eq(loans.bookId, books.id))
    .where(eq(loans.id, loanId))
    .limit(1);

  const record = loanRows[0];
  if (!record) {
    throw AppError.notFound('El préstamo especificado no existe.');
  }

  if (record.loan.userId !== userId && !isAdmin) {
    throw AppError.forbidden('No tienes permiso para renovar el préstamo de otro usuario.');
  }

  // 1. Sincronizar mora y sanciones del propietario del préstamo (Módulo 4 y 5)
  const syncStats = await syncUserSanctions(record.loan.userId);

  // 2. Sanción Activa: si el usuario está bloqueado por cualquier infracción, rechazar renovación
  if (syncStats.isSanctioned) {
    throw AppError.userSanctioned(
      'Tu solicitud de renovación fue rechazada porque tienes una sanción activa por préstamos en mora.'
    );
  }

  // Re-fetch loan in case syncUserSanctions marked it as overdue
  const refreshedRows = await db
    .select()
    .from(loans)
    .where(eq(loans.id, loanId))
    .limit(1);
  const currentLoan = refreshedRows[0]!;

  // 3. Condición de Tiempo y Estado: únicamente si está 'active' y no ha vencido su fecha límite
  const now = new Date();
  if (
    currentLoan.status !== 'active' ||
    !currentLoan.dueDate ||
    currentLoan.dueDate.getTime() <= now.getTime()
  ) {
    throw AppError.loanNotRenewableStatus();
  }

  // 4. Límite de Renovaciones: máximo 1 renovación por préstamo
  if (currentLoan.renewalCount >= 1) {
    throw AppError.maxRenewalsReached();
  }

  // 5. Extender la fecha de entrega por un periodo idéntico al original (loanPeriodDays)
  const extensionMs = currentLoan.loanPeriodDays * 24 * 60 * 60 * 1000;
  const newDueDate = new Date(currentLoan.dueDate.getTime() + extensionMs);
  const nextRenewalCount = currentLoan.renewalCount + 1;

  await db
    .update(loans)
    .set({
      dueDate: newDueDate,
      renewalCount: nextRenewalCount,
      updatedAt: now,
    })
    .where(eq(loans.id, loanId));

  const updatedLoan = {
    ...currentLoan,
    dueDate: newDueDate,
    renewalCount: nextRenewalCount,
    updatedAt: now,
  };

  res.status(200).json({
    success: true,
    message: `Préstamo renovado exitosamente por ${currentLoan.loanPeriodDays} días adicionales.`,
    data: formatLoanDTO(updatedLoan, {
      userIsSanctioned: false,
      book: {
        id: record.book.id,
        title: record.book.title,
        author: record.book.author,
        isbn: record.book.isbn,
        coverImage: record.book.coverImage,
        category: record.book.category,
        availableStock: record.book.availableStock,
      },
    }),
  });
});

// POST /api/loans/:id/cancel
router.post('/:id/cancel', requireAuth, async (req, res) => {
  const loanId = String(req.params.id);
  const userId = req.authUser!.id;
  const isAdmin = req.authUser!.role === 'admin';

  const rows = await db
    .select({ loan: loans, book: books })
    .from(loans)
    .innerJoin(books, eq(loans.bookId, books.id))
    .where(eq(loans.id, loanId))
    .limit(1);

  const record = rows[0];
  if (!record) {
    throw AppError.notFound('La solicitud de préstamo no fue encontrada.');
  }

  if (record.loan.userId !== userId && !isAdmin) {
    throw AppError.forbidden('No puedes cancelar la solicitud de otro usuario.');
  }

  if (record.loan.status !== 'requested') {
    throw AppError.badRequest(
      'Solo se pueden cancelar préstamos en estado "Solicitado" antes de su entrega física.'
    );
  }

  const now = new Date();
  await db
    .update(loans)
    .set({
      status: 'cancelled',
      updatedAt: now,
    })
    .where(eq(loans.id, loanId));

  res.status(200).json({
    success: true,
    message: 'Solicitud de préstamo cancelada correctamente.',
    data: formatLoanDTO(
      { ...record.loan, status: 'cancelled', updatedAt: now },
      {
        book: {
          id: record.book.id,
          title: record.book.title,
          author: record.book.author,
          isbn: record.book.isbn,
          coverImage: record.book.coverImage,
          category: record.book.category,
          availableStock: record.book.availableStock,
        },
      }
    ),
  });
});

export default router;
