import { and, eq, lt } from 'drizzle-orm';
import { db } from '../db/index.js';
import { loans, user } from '../db/schema.js';

export interface SanctionSyncResult {
  userId: string;
  isSanctioned: boolean;
  sanctionReason: string | null;
  overdueCount: number;
  activeCount: number;
  requestedCount: number;
  returnedCount: number;
}

/**
 * Sincroniza los préstamos vencidos de un usuario específico y actualiza
 * automáticamente su estado de sanción (Módulo 5).
 */
export async function syncUserSanctions(userId: string): Promise<SanctionSyncResult> {
  const now = new Date();

  // 1. Marcar como 'overdue' cualquier préstamo 'active' cuya dueDate haya vencido
  await db
    .update(loans)
    .set({
      status: 'overdue',
      updatedAt: now,
    })
    .where(
      and(
        eq(loans.userId, userId),
        eq(loans.status, 'active'),
        lt(loans.dueDate, now)
      )
    );

  // 2. Consultar todos los préstamos del usuario para calcular conteos y mora
  const userLoans = await db
    .select()
    .from(loans)
    .where(eq(loans.userId, userId));

  let overdueCount = 0;
  let activeCount = 0;
  let requestedCount = 0;
  let returnedCount = 0;

  for (const loan of userLoans) {
    if (loan.status === 'overdue') overdueCount++;
    else if (loan.status === 'active') activeCount++;
    else if (loan.status === 'requested') requestedCount++;
    else if (loan.status === 'returned') returnedCount++;
  }

  const shouldBeSanctioned = overdueCount > 0;
  const sanctionReason = shouldBeSanctioned
    ? `Cuenta bloqueada automáticamente: tienes ${overdueCount} ${
        overdueCount === 1 ? 'libro en mora pendiente' : 'libros en mora pendientes'
      } de devolución.`
    : null;

  await db
    .update(user)
    .set({
      isSanctioned: shouldBeSanctioned,
      sanctionReason,
      updatedAt: now,
    })
    .where(eq(user.id, userId));

  return {
    userId,
    isSanctioned: shouldBeSanctioned,
    sanctionReason,
    overdueCount,
    activeCount,
    requestedCount,
    returnedCount,
  };
}

/**
 * Sincroniza globalmente todos los préstamos vencidos de la biblioteca
 * y actualiza el estado de sanción de todos los usuarios (Módulo 5 y 8).
 */
export async function syncAllSanctions(): Promise<{
  updatedOverdueLoans: number;
  sanctionedUsersCount: number;
}> {
  const now = new Date();

  // 1. Actualizar todos los préstamos activos cuya fecha límite ya venció
  const expiredActiveLoans = await db
    .select({ id: loans.id })
    .from(loans)
    .where(and(eq(loans.status, 'active'), lt(loans.dueDate, now)));

  if (expiredActiveLoans.length > 0) {
    await db
      .update(loans)
      .set({
        status: 'overdue',
        updatedAt: now,
      })
      .where(and(eq(loans.status, 'active'), lt(loans.dueDate, now)));
  }

  // 2. Obtener todos los usuarios y préstamos en mora
  const allUsers = await db.select().from(user);
  const allOverdueLoans = await db
    .select()
    .from(loans)
    .where(eq(loans.status, 'overdue'));

  const overdueByUser = new Map<string, number>();
  for (const loan of allOverdueLoans) {
    overdueByUser.set(loan.userId, (overdueByUser.get(loan.userId) || 0) + 1);
  }

  let sanctionedUsersCount = 0;

  for (const u of allUsers) {
    const userOverdueCount = overdueByUser.get(u.id) || 0;
    const shouldBeSanctioned = userOverdueCount > 0;
    if (shouldBeSanctioned) sanctionedUsersCount++;

    const expectedReason = shouldBeSanctioned
      ? `Cuenta bloqueada automáticamente: tienes ${userOverdueCount} ${
          userOverdueCount === 1 ? 'libro en mora pendiente' : 'libros en mora pendientes'
        } de devolución.`
      : null;

    if (u.isSanctioned !== shouldBeSanctioned || u.sanctionReason !== expectedReason) {
      await db
        .update(user)
        .set({
          isSanctioned: shouldBeSanctioned,
          sanctionReason: expectedReason,
          updatedAt: now,
        })
        .where(eq(user.id, u.id));
    }
  }

  return {
    updatedOverdueLoans: expiredActiveLoans.length,
    sanctionedUsersCount,
  };
}
