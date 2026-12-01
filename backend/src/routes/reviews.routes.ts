import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { and, eq } from 'drizzle-orm';
import { db } from '../db/index.js';
import { books, reviews } from '../db/schema.js';
import { AppError } from '../errors/AppError.js';
import { requireAuth } from '../middlewares/auth.middleware.js';
import { toIsoString, type ReviewDTO } from '../utils/dto.js';

const router = Router();

const createReviewSchema = z.object({
  bookId: z
    .string({ message: 'El identificador del libro (bookId) es obligatorio.' })
    .trim()
    .min(1, 'Debes indicar el libro a evaluar.'),
  rating: z.coerce
    .number({ message: 'La calificación por estrellas es obligatoria.' })
    .int('La calificación debe ser un número entero.')
    .min(1, 'La calificación mínima es de 1 estrella.')
    .max(5, 'La calificación máxima es de 5 estrellas.'),
  comment: z
    .string({ message: 'El comentario de la reseña es obligatorio.' })
    .trim()
    .min(5, 'El comentario debe tener al menos 5 caracteres.')
    .max(1200, 'El comentario no puede superar 1200 caracteres.'),
});

const updateReviewSchema = z.object({
  rating: z.coerce
    .number({ message: 'La calificación por estrellas es obligatoria.' })
    .int('La calificación debe ser un número entero.')
    .min(1, 'La calificación mínima es de 1 estrella.')
    .max(5, 'La calificación máxima es de 5 estrellas.'),
  comment: z
    .string({ message: 'El comentario de la reseña es obligatorio.' })
    .trim()
    .min(5, 'El comentario debe tener al menos 5 caracteres.')
    .max(1200, 'El comentario no puede superar 1200 caracteres.'),
});

// POST /api/reviews
router.post('/', requireAuth, async (req, res) => {
  const authUser = req.authUser!;
  const parsed = createReviewSchema.parse(req.body);

  const bookRows = await db
    .select({ id: books.id })
    .from(books)
    .where(eq(books.id, parsed.bookId))
    .limit(1);
  if (bookRows.length === 0) {
    throw AppError.notFound('El libro que intentas reseñar no existe.');
  }

  // Control de duplicados: 1 sola reseña por usuario por libro
  const existing = await db
    .select({ id: reviews.id })
    .from(reviews)
    .where(and(eq(reviews.userId, authUser.id), eq(reviews.bookId, parsed.bookId)))
    .limit(1);

  if (existing.length > 0) {
    throw AppError.duplicateReview();
  }

  const now = new Date();
  const newReview = {
    id: `rev-${crypto.randomUUID().slice(0, 8)}`,
    userId: authUser.id,
    bookId: parsed.bookId,
    rating: parsed.rating,
    comment: parsed.comment,
    createdAt: now,
    updatedAt: now,
  };

  await db.insert(reviews).values(newReview);

  const dto: ReviewDTO = {
    id: newReview.id,
    userId: newReview.userId,
    bookId: newReview.bookId,
    rating: newReview.rating,
    comment: newReview.comment,
    createdAt: toIsoString(newReview.createdAt),
    updatedAt: toIsoString(newReview.updatedAt),
    user: {
      id: authUser.id,
      name: authUser.name,
      role: authUser.role,
    },
  };

  res.status(201).json({
    success: true,
    message: 'Tu reseña y valoración han sido publicadas exitosamente.',
    data: dto,
  });
});

// PUT /api/reviews/:id
router.put('/:id', requireAuth, async (req, res) => {
  const reviewId = String(req.params.id);
  const authUser = req.authUser!;
  const parsed = updateReviewSchema.parse(req.body);

  const existingRows = await db
    .select()
    .from(reviews)
    .where(eq(reviews.id, reviewId))
    .limit(1);

  const existing = existingRows[0];
  if (!existing) {
    throw AppError.notFound('La reseña especificada no fue encontrada.');
  }

  if (existing.userId !== authUser.id) {
    throw AppError.forbidden('Solo puedes editar tus propias reseñas.');
  }

  const now = new Date();
  await db
    .update(reviews)
    .set({
      rating: parsed.rating,
      comment: parsed.comment,
      updatedAt: now,
    })
    .where(eq(reviews.id, reviewId));

  const dto: ReviewDTO = {
    id: existing.id,
    userId: existing.userId,
    bookId: existing.bookId,
    rating: parsed.rating,
    comment: parsed.comment,
    createdAt: toIsoString(existing.createdAt),
    updatedAt: toIsoString(now),
    user: {
      id: authUser.id,
      name: authUser.name,
      role: authUser.role,
    },
  };

  res.status(200).json({
    success: true,
    message: 'Tu reseña ha sido actualizada exitosamente.',
    data: dto,
  });
});

// DELETE /api/reviews/:id
router.delete('/:id', requireAuth, async (req, res) => {
  const reviewId = String(req.params.id);
  const authUser = req.authUser!;

  const existingRows = await db
    .select()
    .from(reviews)
    .where(eq(reviews.id, reviewId))
    .limit(1);

  const existing = existingRows[0];
  if (!existing) {
    throw AppError.notFound('La reseña especificada no fue encontrada.');
  }

  if (existing.userId !== authUser.id && authUser.role !== 'admin') {
    throw AppError.forbidden('No tienes permisos para eliminar la reseña de otro usuario.');
  }

  await db.delete(reviews).where(eq(reviews.id, reviewId));

  res.status(200).json({
    success: true,
    message: 'Reseña eliminada correctamente.',
    data: { id: reviewId },
  });
});

export default router;
