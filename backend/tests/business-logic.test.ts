import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import type { Server } from 'node:http';
import { eq } from 'drizzle-orm';
import { app } from '../src/app.js';
import { initializeDatabase } from '../src/db/init.js';
import { db } from '../src/db/index.js';
import { loans } from '../src/db/schema.js';

let server: Server;
let baseUrl: string;

let adminToken = '';
let anaToken = '';
let carlosToken = '';
let luciaToken = '';
let luciaId = '';

async function apiRequest(
  path: string,
  options: {
    method?: string;
    token?: string;
    body?: unknown;
  } = {}
) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (options.token) {
    headers['Authorization'] = `Bearer ${options.token}`;
  }

  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const json = (await res.json()) as Record<string, any>;
  return { status: res.status, body: json };
}

describe('Sistema de Gestión de Biblioteca Universitaria - 8 Módulos de Negocio', () => {
  beforeAll(async () => {
    await initializeDatabase({ seedIfEmpty: true });
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => {
        const address = server.address();
        const port = typeof address === 'object' && address ? address.port : 4000;
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  // ==========================================================================
  // MÓDULO 2: CATÁLOGO PÚBLICO E INVENTARIO DINÁMICO
  // ==========================================================================
  it('Módulo 2: Permite acceso público al catálogo con búsqueda, filtros y estados Disponible/Agotado', async () => {
    const { status, body } = await apiRequest('/api/books');
    expect(status).toBe(200);
    expect(body.success).toBe(true);
    expect(Array.isArray(body.data)).toBe(true);
    expect(body.data.length).toBeGreaterThanOrEqual(12);

    const ddia = body.data.find((b: any) => b.id === 'book-ddia');
    expect(ddia).toBeDefined();
    expect(ddia.availableStock).toBe(0);
    expect(ddia.availabilityStatus).toBe('OUT_OF_STOCK');
    expect(ddia.availabilityLabel).toBe('Agotado');

    const cleanCode = body.data.find((b: any) => b.id === 'book-clean-code');
    expect(cleanCode).toBeDefined();
    expect(cleanCode.availableStock).toBeGreaterThan(0);
    expect(cleanCode.availabilityStatus).toBe('AVAILABLE');
    expect(cleanCode.availabilityLabel).toBe('Disponible');

    // Filtro por agotados
    const outOfStockRes = await apiRequest('/api/books?availability=out_of_stock');
    expect(outOfStockRes.status).toBe(200);
    expect(outOfStockRes.body.data.length).toBeGreaterThanOrEqual(2);
    expect(outOfStockRes.body.data.every((b: any) => b.availableStock === 0)).toBe(true);

    // Detalle público de libro con reseñas globales
    const detailRes = await apiRequest('/api/books/book-clean-code');
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.data.averageRating).toBe(4.5);
    expect(detailRes.body.data.reviewsCount).toBe(2);
  });

  // ==========================================================================
  // MÓDULO 1: USUARIOS, AUTENTICACIÓN Y CONTROL DE ROLES + EXCEPTION HANDLER
  // ==========================================================================
  it('Módulo 1 y Exception Handler: Protege rutas autenticadas, valida con Zod y distingue Estudiante vs Admin', async () => {
    // 1. Acceso sin sesión -> 401 UNAUTHORIZED
    const unauthRes = await apiRequest('/api/loans/request', {
      method: 'POST',
      body: { bookId: 'book-clean-code' },
    });
    expect(unauthRes.status).toBe(401);
    expect(unauthRes.body.success).toBe(false);
    expect(unauthRes.body.error.code).toBe('UNAUTHORIZED');

    // 2. Error de validación Zod -> 400 VALIDATION_ERROR con details
    const invalidLogin = await apiRequest('/api/users/login', {
      method: 'POST',
      body: { email: 'correo-invalido', password: '' },
    });
    expect(invalidLogin.status).toBe(400);
    expect(invalidLogin.body.error.code).toBe('VALIDATION_ERROR');
    expect(Array.isArray(invalidLogin.body.error.details)).toBe(true);

    // 3. Login como Administrador
    const adminLogin = await apiRequest('/api/users/login', {
      method: 'POST',
      body: { email: 'admin@universidad.edu', password: 'Admin123!' },
    });
    expect(adminLogin.status).toBe(200);
    expect(adminLogin.body.data.user.role).toBe('admin');
    adminToken = adminLogin.body.data.token;

    // 4. Login como Estudiante Regular (Ana)
    const anaLogin = await apiRequest('/api/users/login', {
      method: 'POST',
      body: { email: 'ana.garcia@universidad.edu', password: 'Estudiante123!' },
    });
    expect(anaLogin.status).toBe(200);
    expect(anaLogin.body.data.user.role).toBe('student');
    expect(anaLogin.body.data.user.isSanctioned).toBe(false);
    anaToken = anaLogin.body.data.token;

    // 5. Login como Estudiante Sancionado (Carlos)
    const carlosLogin = await apiRequest('/api/users/login', {
      method: 'POST',
      body: { email: 'carlos.mendez@universidad.edu', password: 'Estudiante123!' },
    });
    expect(carlosLogin.status).toBe(200);
    expect(carlosLogin.body.data.user.isSanctioned).toBe(true);
    carlosToken = carlosLogin.body.data.token;

    // 6. Login como Estudiante Lucía
    const luciaLogin = await apiRequest('/api/users/login', {
      method: 'POST',
      body: { email: 'lucia.torres@universidad.edu', password: 'Estudiante123!' },
    });
    expect(luciaLogin.status).toBe(200);
    luciaToken = luciaLogin.body.data.token;
    luciaId = luciaLogin.body.data.user.id;

    // 7. Estudiante intentando usar endpoint de Admin -> 403 FORBIDDEN
    const forbiddenRes = await apiRequest('/api/admin/dashboard', {
      token: anaToken,
    });
    expect(forbiddenRes.status).toBe(403);
    expect(forbiddenRes.body.error.code).toBe('FORBIDDEN');
  });

  // ==========================================================================
  // MÓDULO 3: PRÉSTAMOS, LÍMITE DE 3 SIMULTÁNEOS, UNICIDAD Y STOCK DINÁMICO
  // ==========================================================================
  it('Módulo 3: Aplica límite de 3 préstamos simultáneos, unicidad por libro, rechazo por agotado y disminución automática de stock al entregar', async () => {
    // 1. Rechaza libro agotado -> 409 BOOK_OUT_OF_STOCK
    const outOfStockLoan = await apiRequest('/api/loans/request', {
      method: 'POST',
      token: anaToken,
      body: { bookId: 'book-ddia' },
    });
    expect(outOfStockLoan.status).toBe(409);
    expect(outOfStockLoan.body.error.code).toBe('BOOK_OUT_OF_STOCK');

    // 2. Rechaza ejemplar duplicado del mismo libro -> 409 DUPLICATE_BOOK_LOAN
    const duplicateLoan = await apiRequest('/api/loans/request', {
      method: 'POST',
      token: anaToken,
      body: { bookId: 'book-clean-code' },
    });
    expect(duplicateLoan.status).toBe(409);
    expect(duplicateLoan.body.error.code).toBe('DUPLICATE_BOOK_LOAN');

    // 3. Ana ya tiene 2 préstamos abiertos (1 active + 1 requested). Solicita el 3er libro -> 201 Created
    const thirdLoan = await apiRequest('/api/loans/request', {
      method: 'POST',
      token: anaToken,
      body: { bookId: 'book-algebra-strang', loanPeriodDays: 7 },
    });
    expect(thirdLoan.status).toBe(201);
    expect(thirdLoan.body.data.status).toBe('requested');
    const thirdLoanId = thirdLoan.body.data.id;

    // 4. Ana intenta solicitar un 4to libro simultáneo -> 422 MAX_SIMULTANEOUS_LOANS
    const fourthLoan = await apiRequest('/api/loans/request', {
      method: 'POST',
      token: anaToken,
      body: { bookId: 'book-fisica-sears' },
    });
    expect(fourthLoan.status).toBe(422);
    expect(fourthLoan.body.error.code).toBe('MAX_SIMULTANEOUS_LOANS');

    // 5. Bibliotecario entrega físicamente el 3er libro -> pasa a 'active' y disminuye availableStock de 3 a 2
    const deliverRes = await apiRequest(`/api/admin/loans/${thirdLoanId}/deliver`, {
      method: 'POST',
      token: adminToken,
      body: { loanPeriodDays: 7, notes: 'Entregado en ventanilla 1' },
    });
    expect(deliverRes.status).toBe(200);
    expect(deliverRes.body.data.status).toBe('active');
    expect(deliverRes.body.data.book.availableStock).toBe(2);
  });

  // ==========================================================================
  // MÓDULO 4: RENOVACIÓN DE PRÉSTAMOS
  // ==========================================================================
  it('Módulo 4: Permite máximo 1 renovación por préstamo activo vigente extendiendo por el periodo original y rechaza una segunda renovación', async () => {
    // 1. No permite renovar un préstamo en estado 'requested' -> 400 LOAN_NOT_RENEWABLE_STATUS
    const renewRequested = await apiRequest('/api/loans/loan-demo-ana-requested/renew', {
      method: 'POST',
      token: anaToken,
    });
    expect(renewRequested.status).toBe(400);
    expect(renewRequested.body.error.code).toBe('LOAN_NOT_RENEWABLE_STATUS');

    // 2. Renueva préstamo activo 'loan-demo-ana-active' (1ra vez) -> 200 OK
    const beforeLoans = await apiRequest('/api/loans/my', { token: anaToken });
    const targetBefore = beforeLoans.body.data.find(
      (l: any) => l.id === 'loan-demo-ana-active'
    );
    const oldDueDateMs = new Date(targetBefore.dueDate).getTime();

    const renewFirst = await apiRequest('/api/loans/loan-demo-ana-active/renew', {
      method: 'POST',
      token: anaToken,
    });
    expect(renewFirst.status).toBe(200);
    expect(renewFirst.body.data.renewalCount).toBe(1);
    expect(renewFirst.body.data.canRenew).toBe(false);

    const newDueDateMs = new Date(renewFirst.body.data.dueDate).getTime();
    const diffDays = Math.round((newDueDateMs - oldDueDateMs) / (1000 * 60 * 60 * 24));
    expect(diffDays).toBe(14); // Extendido exactamente por su periodo original de 14 días

    // 3. Intentar renovar por 2da vez -> 422 MAX_RENEWALS_REACHED
    const renewSecond = await apiRequest('/api/loans/loan-demo-ana-active/renew', {
      method: 'POST',
      token: anaToken,
    });
    expect(renewSecond.status).toBe(422);
    expect(renewSecond.body.error.code).toBe('MAX_RENEWALS_REACHED');
  });

  // ==========================================================================
  // MÓDULO 5: SANCIONES AUTOMÁTICAS Y LEVANTAMIENTO AL DEVOLVER
  // ==========================================================================
  it('Módulo 5: Bloquea solicitudes y renovaciones de usuarios sancionados y levanta automáticamente la sanción al devolver el libro en mora', async () => {
    // 1. Carlos está sancionado por tener 'loan-demo-carlos-overdue' vencido -> No puede pedir libros
    const carlosRequest = await apiRequest('/api/loans/request', {
      method: 'POST',
      token: carlosToken,
      body: { bookId: 'book-calculo-stewart' },
    });
    expect(carlosRequest.status).toBe(403);
    expect(carlosRequest.body.error.code).toBe('USER_SANCTIONED');

    // 2. Carlos tampoco puede renovar su otro préstamo vigente 'loan-demo-carlos-active'
    const carlosRenew = await apiRequest('/api/loans/loan-demo-carlos-active/renew', {
      method: 'POST',
      token: carlosToken,
    });
    expect(carlosRenew.status).toBe(403);
    expect(carlosRenew.body.error.code).toBe('USER_SANCTIONED');

    // 3. Bibliotecario registra la devolución del libro atrasado de Carlos ('book-ddia')
    const returnRes = await apiRequest(
      '/api/admin/loans/loan-demo-carlos-overdue/return',
      {
        method: 'POST',
        token: adminToken,
        body: { notes: 'Libro devuelto en mostrador; mora saldada.' },
      }
    );
    expect(returnRes.status).toBe(200);
    expect(returnRes.body.data.status).toBe('returned');
    expect(returnRes.body.data.book.availableStock).toBe(1); // Subió de 0 (Agotado) a 1 (Disponible)
    expect(returnRes.body.meta.sanctionLifted).toBe(true);
    expect(returnRes.body.meta.userIsSanctioned).toBe(false);

    // 4. Ahora que la sanción se levantó automáticamente, Carlos PUEDE renovar su préstamo vigente
    const carlosRenewAfter = await apiRequest(
      '/api/loans/loan-demo-carlos-active/renew',
      {
        method: 'POST',
        token: carlosToken,
      }
    );
    expect(carlosRenewAfter.status).toBe(200);
    expect(carlosRenewAfter.body.data.renewalCount).toBe(1);
  });

  // ==========================================================================
  // MÓDULO 6: LISTA DE DESEOS Y MONITOREO DE DISPONIBILIDAD DE STOCK
  // ==========================================================================
  it('Módulo 6: Gestiona lista de deseos personal y refleja en tiempo real cuando un libro agotado vuelve a tener stock disponible', async () => {
    // 1. Ana consulta su wishlist: 'book-ddia' estaba agotado y ahora tras la devolución de Carlos aparece AVAILABLE
    const wishlistRes = await apiRequest('/api/wishlist', { token: anaToken });
    expect(wishlistRes.status).toBe(200);
    const ddiaInWishlist = wishlistRes.body.data.find(
      (item: any) => item.bookId === 'book-ddia'
    );
    expect(ddiaInWishlist).toBeDefined();
    expect(ddiaInWishlist.book.availableStock).toBe(1);
    expect(ddiaInWishlist.book.availabilityStatus).toBe('AVAILABLE');

    // 2. Toggle para agregar y remover un libro de la wishlist
    const addToggle = await apiRequest('/api/wishlist/toggle', {
      method: 'POST',
      token: luciaToken,
      body: { bookId: 'book-republica-platon' },
    });
    expect(addToggle.status).toBe(201);
    expect(addToggle.body.data.inWishlist).toBe(true);

    const removeToggle = await apiRequest('/api/wishlist/toggle', {
      method: 'POST',
      token: luciaToken,
      body: { bookId: 'book-republica-platon' },
    });
    expect(removeToggle.status).toBe(200);
    expect(removeToggle.body.data.inWishlist).toBe(false);
  });

  // ==========================================================================
  // MÓDULO 7: RESEÑAS, CALIFICACIÓN GLOBAL Y CONTROL DE DUPLICADOS
  // ==========================================================================
  it('Módulo 7: Calcula promedio global de estrellas, impide reseñas duplicadas por libro y permite editar y eliminar la reseña propia', async () => {
    // 1. Lucía publica reseña en 'book-algebra-strang' (5 estrellas)
    const createRev = await apiRequest('/api/reviews', {
      method: 'POST',
      token: luciaToken,
      body: {
        bookId: 'book-algebra-strang',
        rating: 5,
        comment: 'Una obra maestra para comprender autovalores y subespacios.',
      },
    });
    expect(createRev.status).toBe(201);
    const reviewId = createRev.body.data.id;

    // 2. Lucía intenta publicar una segunda reseña en el mismo libro -> 409 DUPLICATE_REVIEW
    const dupRev = await apiRequest('/api/reviews', {
      method: 'POST',
      token: luciaToken,
      body: {
        bookId: 'book-algebra-strang',
        rating: 4,
        comment: 'Segunda reseña duplicada no permitida.',
      },
    });
    expect(dupRev.status).toBe(409);
    expect(dupRev.body.error.code).toBe('DUPLICATE_REVIEW');

    // 3. Lucía edita su reseña a 4 estrellas -> promedio del libro pasa a 4.0
    const editRev = await apiRequest(`/api/reviews/${reviewId}`, {
      method: 'PUT',
      token: luciaToken,
      body: {
        rating: 4,
        comment: 'Excelente libro de álgebra lineal, muy riguroso y didáctico.',
      },
    });
    expect(editRev.status).toBe(200);
    expect(editRev.body.data.rating).toBe(4);

    const bookCheck = await apiRequest('/api/books/book-algebra-strang');
    expect(bookCheck.body.data.averageRating).toBe(4);
    expect(bookCheck.body.data.reviewsCount).toBe(1);

    // 4. Lucía elimina su reseña -> promedio vuelve a 0
    const delRev = await apiRequest(`/api/reviews/${reviewId}`, {
      method: 'DELETE',
      token: luciaToken,
    });
    expect(delRev.status).toBe(200);
  });

  // ==========================================================================
  // MÓDULO 8: DASHBOARD DE ADMINISTRACIÓN, REPORTES Y PRÉSTAMO MANUAL
  // ==========================================================================
  it('Módulo 8: Provee métricas administrativas, préstamos manuales en mostrador y detección automática de mora', async () => {
    // 1. Registrar préstamo manual en mostrador para Lucía
    const manualRes = await apiRequest('/api/admin/loans/manual', {
      method: 'POST',
      token: adminToken,
      body: {
        userId: luciaId,
        bookId: 'book-constitucional',
        loanPeriodDays: 14,
        notes: 'Préstamo presencial en sala de lectura.',
      },
    });
    expect(manualRes.status).toBe(201);
    expect(manualRes.body.data.status).toBe('active');
    expect(manualRes.body.data.book.availableStock).toBe(2); // Disminuyó de 3 a 2

    const manualLoanId = manualRes.body.data.id;

    // 2. Simular vencimiento de fecha límite (dueDate en el pasado) para verificar bloqueo automático
    const pastDate = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
    await db
      .update(loans)
      .set({ dueDate: pastDate })
      .where(eq(loans.id, manualLoanId));

    // 3. Consultar Dashboard Admin -> sincroniza automáticamente la mora y reporta a Lucía en overdueUsers
    const dashRes = await apiRequest('/api/admin/dashboard', {
      token: adminToken,
    });
    expect(dashRes.status).toBe(200);
    expect(dashRes.body.data.metrics.totalOverdueLoans).toBeGreaterThanOrEqual(1);
    expect(dashRes.body.data.metrics.sanctionedUsersCount).toBeGreaterThanOrEqual(1);
    expect(dashRes.body.data.popularBooks.length).toBeGreaterThan(0);

    const luciaOverdueEntry = dashRes.body.data.overdueUsers.find(
      (entry: any) => entry.user.id === luciaId
    );
    expect(luciaOverdueEntry).toBeDefined();
    expect(luciaOverdueEntry.user.isSanctioned).toBe(true);

    // 4. Devolver el libro vencido de Lucía para dejar su cuenta limpia
    const returnLucia = await apiRequest(`/api/admin/loans/${manualLoanId}/return`, {
      method: 'POST',
      token: adminToken,
    });
    expect(returnLucia.status).toBe(200);
    expect(returnLucia.body.meta.sanctionLifted).toBe(true);
  });
});
