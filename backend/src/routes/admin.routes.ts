import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { db } from '../db/index.js';
import { books, loans, user } from '../db/schema.js';
import { AppError } from '../errors/AppError.js';
import { requireAdmin } from '../middlewares/auth.middleware.js';
import { syncAllSanctions, syncUserSanctions } from '../services/sanction.service.js';
import { getAllBookStatsMap } from './books.routes.js';
import {
  formatBookDTO,
  formatLoanDTO,
  toIsoString,
  type LoanDTO,
  type UserDTO,
} from '../utils/dto.js';

const router = Router();

const deliverLoanSchema = z.object({
  loanPeriodDays: z.coerce
    .number()
    .int()
    .refine((v) => v === 7 || v === 14, {
      message: 'El plazo de entrega debe ser de 7 o 14 días.',
    })
    .optional(),
  notes: z.string().trim().max(300).optional(),
});

const manualLoanSchema = z.object({
  userId: z
    .string({ message: 'Debes seleccionar un estudiante (userId).' })
    .trim()
    .min(1, 'El estudiante es obligatorio.'),
  bookId: z
    .string({ message: 'Debes seleccionar un libro (bookId).' })
    .trim()
    .min(1, 'El libro es obligatorio.'),
  loanPeriodDays: z.coerce
    .number()
    .int()
    .refine((v) => v === 7 || v === 14, {
      message: 'El plazo de entrega debe ser de 7 o 14 días.',
    })
    .optional(),
  notes: z.string().trim().max(300).optional(),
});

const returnLoanSchema = z.object({
  notes: z.string().trim().max(300).optional(),
});

// GET /api/admin/dashboard
router.get('/dashboard', requireAdmin, async (_req, res) => {
  await syncAllSanctions();

  const [allBooksRows, allUsersRows, allLoansRows, statsMap] = await Promise.all([
    db.select().from(books),
    db.select().from(user),
    db
      .select({
        loan: loans,
        book: books,
        userRecord: user,
      })
      .from(loans)
      .innerJoin(books, eq(loans.bookId, books.id))
      .innerJoin(user, eq(loans.userId, user.id))
      .orderBy(desc(loans.requestedAt)),
    getAllBookStatsMap(),
  ]);

  let totalActiveLoans = 0;
  let totalRequestedLoans = 0;
  let totalOverdueLoans = 0;
  let totalReturnedLoans = 0;

  const activeLoansByUser = new Map<string, number>();
  const overdueLoansByUser = new Map<string, LoanDTO[]>();
  const loansCountByBook = new Map<string, { total: number; active: number }>();

  const formattedLoans: LoanDTO[] = allLoansRows.map((row) => {
    const status = row.loan.status;
    if (status === 'active') totalActiveLoans++;
    else if (status === 'requested') totalRequestedLoans++;
    else if (status === 'overdue') totalOverdueLoans++;
    else if (status === 'returned') totalReturnedLoans++;

    if (status === 'active' || status === 'requested' || status === 'overdue') {
      activeLoansByUser.set(
        row.userRecord.id,
        (activeLoansByUser.get(row.userRecord.id) || 0) + 1
      );
    }

    if (status !== 'cancelled') {
      const bookStat = loansCountByBook.get(row.book.id) || { total: 0, active: 0 };
      bookStat.total += 1;
      if (status === 'active' || status === 'overdue') {
        bookStat.active += 1;
      }
      loansCountByBook.set(row.book.id, bookStat);
    }

    const dto = formatLoanDTO(row.loan, {
      userIsSanctioned: row.userRecord.isSanctioned,
      book: {
        id: row.book.id,
        title: row.book.title,
        author: row.book.author,
        isbn: row.book.isbn,
        coverImage: row.book.coverImage,
        category: row.book.category,
        availableStock: row.book.availableStock,
      },
      user: {
        id: row.userRecord.id,
        name: row.userRecord.name,
        email: row.userRecord.email,
        studentCode: row.userRecord.studentCode ?? null,
        isSanctioned: row.userRecord.isSanctioned,
      },
    });

    if (status === 'overdue') {
      const list = overdueLoansByUser.get(row.userRecord.id) || [];
      list.push(dto);
      overdueLoansByUser.set(row.userRecord.id, list);
    }

    return dto;
  });

  let totalPhysicalCopies = 0;
  let availablePhysicalCopies = 0;
  for (const b of allBooksRows) {
    totalPhysicalCopies += b.totalStock;
    availablePhysicalCopies += b.availableStock;
  }

  const sanctionedUsersCount = allUsersRows.filter((u) => u.isSanctioned).length;

  const overdueUsers = allUsersRows
    .filter((u) => u.isSanctioned || (overdueLoansByUser.get(u.id)?.length ?? 0) > 0)
    .map((u) => {
      const userOverdueLoans = overdueLoansByUser.get(u.id) || [];
      const userDto: UserDTO = {
        id: u.id,
        name: u.name,
        email: u.email,
        role: u.role === 'admin' ? 'admin' : 'student',
        studentCode: u.studentCode ?? null,
        image: u.image ?? null,
        isSanctioned: u.isSanctioned,
        sanctionReason: u.sanctionReason ?? null,
        activeLoansCount: activeLoansByUser.get(u.id) || 0,
        overdueLoansCount: userOverdueLoans.length,
        createdAt: toIsoString(u.createdAt),
      };
      return {
        user: userDto,
        overdueLoans: userOverdueLoans,
      };
    });

  const popularBooks = allBooksRows
    .map((b) => {
      const bookDto = formatBookDTO(b, statsMap.get(b.id));
      const counts = loansCountByBook.get(b.id) || { total: 0, active: 0 };
      return {
        book: bookDto,
        totalLoansCount: counts.total,
        activeLoansCount: counts.active,
      };
    })
    .sort((a, b) => {
      if (b.totalLoansCount !== a.totalLoansCount) {
        return b.totalLoansCount - a.totalLoansCount;
      }
      return b.book.averageRating - a.book.averageRating;
    })
    .slice(0, 8);

  res.status(200).json({
    success: true,
    message: 'Reporte administrativo y métricas obtenidos exitosamente.',
    data: {
      metrics: {
        totalActiveLoans: totalActiveLoans + totalOverdueLoans,
        strictlyActiveLoans: totalActiveLoans,
        totalRequestedLoans,
        totalOverdueLoans,
        totalReturnedLoans,
        totalBooksTitleCount: allBooksRows.length,
        totalPhysicalCopies,
        availablePhysicalCopies,
        sanctionedUsersCount,
      },
      overdueUsers,
      popularBooks,
      recentLoans: formattedLoans.slice(0, 15),
    },
  });
});

// GET /api/admin/loans
router.get('/loans', requireAdmin, async (req, res) => {
  await syncAllSanctions();

  const statusFilter = String(req.query.status || 'all').trim().toLowerCase();
  const search = String(req.query.search || '').trim().toLowerCase();
  const userIdFilter = String(req.query.userId || '').trim();
  const bookIdFilter = String(req.query.bookId || '').trim();

  const rows = await db
    .select({
      loan: loans,
      book: books,
      userRecord: user,
    })
    .from(loans)
    .innerJoin(books, eq(loans.bookId, books.id))
    .innerJoin(user, eq(loans.userId, user.id))
    .orderBy(desc(loans.requestedAt));

  let list: LoanDTO[] = rows.map((row) =>
    formatLoanDTO(row.loan, {
      userIsSanctioned: row.userRecord.isSanctioned,
      book: {
        id: row.book.id,
        title: row.book.title,
        author: row.book.author,
        isbn: row.book.isbn,
        coverImage: row.book.coverImage,
        category: row.book.category,
        availableStock: row.book.availableStock,
      },
      user: {
        id: row.userRecord.id,
        name: row.userRecord.name,
        email: row.userRecord.email,
        studentCode: row.userRecord.studentCode ?? null,
        isSanctioned: row.userRecord.isSanctioned,
      },
    })
  );

  if (statusFilter && statusFilter !== 'all') {
    list = list.filter((l) => l.status === statusFilter);
  }

  if (userIdFilter) {
    list = list.filter((l) => l.userId === userIdFilter);
  }

  if (bookIdFilter) {
    list = list.filter((l) => l.bookId === bookIdFilter);
  }

  if (search) {
    list = list.filter(
      (l) =>
        l.book?.title.toLowerCase().includes(search) ||
        l.book?.isbn.toLowerCase().includes(search) ||
        l.user?.name.toLowerCase().includes(search) ||
        l.user?.email.toLowerCase().includes(search) ||
        (l.user?.studentCode && l.user.studentCode.toLowerCase().includes(search))
    );
  }

  res.status(200).json({
    success: true,
    message: 'Listado de préstamos obtenido exitosamente.',
    data: list,
  });
});

// POST /api/admin/loans/:id/deliver
router.post('/loans/:id/deliver', requireAdmin, async (req, res) => {
  const loanId = String(req.params.id);
  const parsed = deliverLoanSchema.parse(req.body || {});

  const rows = await db
    .select({
      loan: loans,
      book: books,
      userRecord: user,
    })
    .from(loans)
    .innerJoin(books, eq(loans.bookId, books.id))
    .innerJoin(user, eq(loans.userId, user.id))
    .where(eq(loans.id, loanId))
    .limit(1);

  const record = rows[0];
  if (!record) {
    throw AppError.notFound('La solicitud de préstamo no fue encontrada.');
  }

  if (record.loan.status !== 'requested') {
    throw AppError.badRequest(
      `Solo se pueden aprobar y entregar préstamos en estado "Solicitado" (estado actual: ${record.loan.status}).`
    );
  }

  // Sincronizar sanciones del estudiante antes de entregar
  const syncStats = await syncUserSanctions(record.userRecord.id);
  if (syncStats.isSanctioned) {
    throw AppError.userSanctioned(
      `El estudiante ${record.userRecord.name} tiene una sanción activa por mora y no puede retirar libros.`
    );
  }

  if (record.book.availableStock <= 0) {
    throw AppError.bookOutOfStock(
      'No hay copias físicas disponibles en este momento para entregar este libro.'
    );
  }

  const now = new Date();
  const periodDays = parsed.loanPeriodDays ?? record.loan.loanPeriodDays ?? 14;
  const dueDate = new Date(now.getTime() + periodDays * 24 * 60 * 60 * 1000);
  const nextAvailableStock = record.book.availableStock - 1;

  // Disminuir automáticamente el stock disponible (Módulo 2 y 3)
  await db
    .update(books)
    .set({
      availableStock: nextAvailableStock,
      updatedAt: now,
    })
    .where(eq(books.id, record.book.id));

  await db
    .update(loans)
    .set({
      status: 'active',
      deliveredAt: now,
      dueDate,
      loanPeriodDays: periodDays,
      notes: parsed.notes ?? record.loan.notes,
      updatedAt: now,
    })
    .where(eq(loans.id, loanId));

  const updatedLoan = {
    ...record.loan,
    status: 'active',
    deliveredAt: now,
    dueDate,
    loanPeriodDays: periodDays,
    notes: parsed.notes ?? record.loan.notes,
    updatedAt: now,
  };

  res.status(200).json({
    success: true,
    message: `Libro entregado físicamente a ${record.userRecord.name}. Fecha límite de devolución fijada a ${periodDays} días.`,
    data: formatLoanDTO(updatedLoan, {
      userIsSanctioned: false,
      book: {
        id: record.book.id,
        title: record.book.title,
        author: record.book.author,
        isbn: record.book.isbn,
        coverImage: record.book.coverImage,
        category: record.book.category,
        availableStock: nextAvailableStock,
      },
      user: {
        id: record.userRecord.id,
        name: record.userRecord.name,
        email: record.userRecord.email,
        studentCode: record.userRecord.studentCode ?? null,
        isSanctioned: false,
      },
    }),
  });
});

// POST /api/admin/loans/manual
router.post('/loans/manual', requireAdmin, async (req, res) => {
  const parsed = manualLoanSchema.parse(req.body);

  const userRows = await db
    .select()
    .from(user)
    .where(eq(user.id, parsed.userId))
    .limit(1);
  const targetUser = userRows[0];
  if (!targetUser) {
    throw AppError.notFound('El usuario seleccionado no existe.');
  }

  const bookRows = await db
    .select()
    .from(books)
    .where(eq(books.id, parsed.bookId))
    .limit(1);
  const targetBook = bookRows[0];
  if (!targetBook) {
    throw AppError.notFound('El libro seleccionado no existe.');
  }

  // 1. Verificar mora y sanción del usuario
  const syncStats = await syncUserSanctions(targetUser.id);
  if (syncStats.isSanctioned) {
    throw AppError.userSanctioned(
      `No se puede registrar el préstamo: ${targetUser.name} tiene la cuenta sancionada por préstamos en mora.`
    );
  }

  // 2. Verificar unicidad de ejemplar por libro
  const duplicateLoan = await db
    .select({ id: loans.id })
    .from(loans)
    .where(
      and(
        eq(loans.userId, targetUser.id),
        eq(loans.bookId, targetBook.id),
        inArray(loans.status, ['requested', 'active', 'overdue'])
      )
    )
    .limit(1);

  if (duplicateLoan.length > 0) {
    throw AppError.duplicateBookLoan(
      `El usuario ${targetUser.name} ya tiene un préstamo o solicitud activa para este mismo libro.`
    );
  }

  // 3. Verificar límite máximo de 3 préstamos simultáneos
  const openCount =
    syncStats.activeCount + syncStats.requestedCount + syncStats.overdueCount;
  if (openCount >= 3) {
    throw AppError.maxSimultaneousLoans(
      `El estudiante ${targetUser.name} ya alcanzó el límite máximo de 3 libros simultáneos.`
    );
  }

  // 4. Verificar stock disponible
  if (targetBook.availableStock <= 0) {
    throw AppError.bookOutOfStock(
      'No quedan copias disponibles en inventario para entregar este libro.'
    );
  }

  const now = new Date();
  const periodDays = parsed.loanPeriodDays ?? 14;
  const dueDate = new Date(now.getTime() + periodDays * 24 * 60 * 60 * 1000);
  const nextAvailableStock = targetBook.availableStock - 1;

  await db
    .update(books)
    .set({
      availableStock: nextAvailableStock,
      updatedAt: now,
    })
    .where(eq(books.id, targetBook.id));

  const newLoan = {
    id: `loan-${crypto.randomUUID().slice(0, 8)}`,
    userId: targetUser.id,
    bookId: targetBook.id,
    status: 'active',
    requestedAt: now,
    deliveredAt: now,
    dueDate,
    returnedAt: null,
    loanPeriodDays: periodDays,
    renewalCount: 0,
    notes: parsed.notes ?? 'Préstamo registrado y entregado manualmente en mostrador.',
    createdAt: now,
    updatedAt: now,
  };

  await db.insert(loans).values(newLoan);

  res.status(201).json({
    success: true,
    message: `Préstamo manual registrado y entregado a ${targetUser.name} por ${periodDays} días.`,
    data: formatLoanDTO(newLoan, {
      userIsSanctioned: false,
      book: {
        id: targetBook.id,
        title: targetBook.title,
        author: targetBook.author,
        isbn: targetBook.isbn,
        coverImage: targetBook.coverImage,
        category: targetBook.category,
        availableStock: nextAvailableStock,
      },
      user: {
        id: targetUser.id,
        name: targetUser.name,
        email: targetUser.email,
        studentCode: targetUser.studentCode ?? null,
        isSanctioned: false,
      },
    }),
  });
});

// POST /api/admin/loans/:id/return
router.post('/loans/:id/return', requireAdmin, async (req, res) => {
  const loanId = String(req.params.id);
  const parsed = returnLoanSchema.parse(req.body || {});

  const rows = await db
    .select({
      loan: loans,
      book: books,
      userRecord: user,
    })
    .from(loans)
    .innerJoin(books, eq(loans.bookId, books.id))
    .innerJoin(user, eq(loans.userId, user.id))
    .where(eq(loans.id, loanId))
    .limit(1);

  const record = rows[0];
  if (!record) {
    throw AppError.notFound('El registro de préstamo no fue encontrado.');
  }

  if (record.loan.status !== 'active' && record.loan.status !== 'overdue') {
    throw AppError.badRequest(
      `Solo se pueden registrar devoluciones de préstamos en estado "Activo" o "Atrasado" (estado actual: ${record.loan.status}).`
    );
  }

  const wasSanctionedBefore = record.userRecord.isSanctioned;
  const now = new Date();
  const nextAvailableStock = Math.min(
    record.book.totalStock,
    record.book.availableStock + 1
  );

  // 1. Incrementar stock disponible automáticamente al devolver el ejemplar (Módulo 2 y 3)
  await db
    .update(books)
    .set({
      availableStock: nextAvailableStock,
      updatedAt: now,
    })
    .where(eq(books.id, record.book.id));

  // 2. Marcar préstamo como 'returned'
  await db
    .update(loans)
    .set({
      status: 'returned',
      returnedAt: now,
      notes: parsed.notes ?? record.loan.notes,
      updatedAt: now,
    })
    .where(eq(loans.id, loanId));

  // 3. Re-sincronizar sanciones del estudiante: si ya devolvió todos los libros en mora, levantar sanción automáticamente (Módulo 5)
  const syncAfterReturn = await syncUserSanctions(record.userRecord.id);
  const sanctionLifted = wasSanctionedBefore && !syncAfterReturn.isSanctioned;

  const updatedLoan = {
    ...record.loan,
    status: 'returned',
    returnedAt: now,
    notes: parsed.notes ?? record.loan.notes,
    updatedAt: now,
  };

  res.status(200).json({
    success: true,
    message: sanctionLifted
      ? `Devolución registrada exitosamente. El stock aumentó a ${nextAvailableStock} y la sanción de ${record.userRecord.name} fue levantada automáticamente.`
      : `Devolución registrada exitosamente. El ejemplar vuelve a estar disponible en el catálogo (Stock disponible: ${nextAvailableStock}).`,
    data: formatLoanDTO(updatedLoan, {
      userIsSanctioned: syncAfterReturn.isSanctioned,
      book: {
        id: record.book.id,
        title: record.book.title,
        author: record.book.author,
        isbn: record.book.isbn,
        coverImage: record.book.coverImage,
        category: record.book.category,
        availableStock: nextAvailableStock,
      },
      user: {
        id: record.userRecord.id,
        name: record.userRecord.name,
        email: record.userRecord.email,
        studentCode: record.userRecord.studentCode ?? null,
        isSanctioned: syncAfterReturn.isSanctioned,
      },
    }),
    meta: {
      sanctionLifted,
      userIsSanctioned: syncAfterReturn.isSanctioned,
    },
  });
});

// GET /api/admin/users
router.get('/users', requireAdmin, async (_req, res) => {
  await syncAllSanctions();

  const [allUsers, allOpenLoans] = await Promise.all([
    db.select().from(user),
    db
      .select()
      .from(loans)
      .where(inArray(loans.status, ['requested', 'active', 'overdue'])),
  ]);

  const countsByUser = new Map<string, { active: number; overdue: number }>();
  for (const l of allOpenLoans) {
    const entry = countsByUser.get(l.userId) || { active: 0, overdue: 0 };
    entry.active += 1;
    if (l.status === 'overdue') entry.overdue += 1;
    countsByUser.set(l.userId, entry);
  }

  const list: UserDTO[] = allUsers.map((u) => {
    const counts = countsByUser.get(u.id) || { active: 0, overdue: 0 };
    return {
      id: u.id,
      name: u.name,
      email: u.email,
      role: u.role === 'admin' ? 'admin' : 'student',
      studentCode: u.studentCode ?? null,
      image: u.image ?? null,
      isSanctioned: u.isSanctioned,
      sanctionReason: u.sanctionReason ?? null,
      activeLoansCount: counts.active,
      overdueLoansCount: counts.overdue,
      createdAt: toIsoString(u.createdAt),
    };
  });

  res.status(200).json({
    success: true,
    message: 'Listado de usuarios y estado de sanciones obtenido exitosamente.',
    data: list,
  });
});

// POST /api/admin/sanctions/sync
router.post('/sanctions/sync', requireAdmin, async (_req, res) => {
  const result = await syncAllSanctions();
  res.status(200).json({
    success: true,
    message:
      'Sincronización global de préstamos vencidos y sanciones ejecutada correctamente.',
    data: result,
  });
});

export default router;
