import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { db } from '../db/index.js';
import { books, loans, reviews, user } from '../db/schema.js';
import { AppError } from '../errors/AppError.js';
import { requireAdmin } from '../middlewares/auth.middleware.js';
import {
  formatBookDTO,
  toIsoString,
  type BookDTO,
  type ReviewDTO,
} from '../utils/dto.js';

const router = Router();

const createBookSchema = z.object({
  title: z
    .string({ message: 'El título del libro es obligatorio.' })
    .trim()
    .min(2, 'El título debe tener al menos 2 caracteres.')
    .max(200, 'El título no puede exceder 200 caracteres.'),
  author: z
    .string({ message: 'El autor es obligatorio.' })
    .trim()
    .min(2, 'El autor debe tener al menos 2 caracteres.')
    .max(150, 'El nombre del autor no puede exceder 150 caracteres.'),
  category: z
    .string({ message: 'La categoría es obligatoria.' })
    .trim()
    .min(2, 'La categoría debe tener al menos 2 caracteres.')
    .max(100, 'La categoría no puede exceder 100 caracteres.'),
  isbn: z
    .string({ message: 'El código ISBN es obligatorio.' })
    .trim()
    .min(5, 'El código ISBN debe tener al menos 5 caracteres.')
    .max(40, 'El código ISBN no puede exceder 40 caracteres.'),
  description: z
    .string({ message: 'La descripción o sinopsis es obligatoria.' })
    .trim()
    .min(10, 'La descripción debe tener al menos 10 caracteres.'),
  coverImage: z
    .string({ message: 'La URL de portada es obligatoria.' })
    .trim()
    .url('La imagen de portada debe ser una URL válida.'),
  totalStock: z.coerce
    .number({ message: 'El stock total debe ser un número.' })
    .int('El stock total debe ser un número entero.')
    .min(1, 'El stock total debe ser de al menos 1 ejemplar.')
    .max(500, 'El stock total no puede superar 500 ejemplares.'),
  availableStock: z.coerce
    .number()
    .int()
    .min(0, 'El stock disponible no puede ser negativo.')
    .optional(),
  publishedYear: z.coerce
    .number()
    .int()
    .min(1400, 'Año de publicación inválido.')
    .max(2100, 'Año de publicación inválido.')
    .nullable()
    .optional(),
  publisher: z.string().trim().max(120).nullable().optional(),
});

const updateBookSchema = createBookSchema.partial();

export async function getAllBookStatsMap(): Promise<
  Map<string, { averageRating: number; reviewsCount: number; totalBorrows: number }>
> {
  const allReviews = await db
    .select({
      bookId: reviews.bookId,
      rating: reviews.rating,
    })
    .from(reviews);

  const allLoans = await db
    .select({
      bookId: loans.bookId,
      status: loans.status,
    })
    .from(loans);

  const map = new Map<
    string,
    { sumRating: number; reviewsCount: number; totalBorrows: number }
  >();

  for (const r of allReviews) {
    const entry = map.get(r.bookId) || { sumRating: 0, reviewsCount: 0, totalBorrows: 0 };
    entry.sumRating += r.rating;
    entry.reviewsCount += 1;
    map.set(r.bookId, entry);
  }

  for (const l of allLoans) {
    if (l.status !== 'cancelled') {
      const entry = map.get(l.bookId) || { sumRating: 0, reviewsCount: 0, totalBorrows: 0 };
      entry.totalBorrows += 1;
      map.set(l.bookId, entry);
    }
  }

  const finalMap = new Map<
    string,
    { averageRating: number; reviewsCount: number; totalBorrows: number }
  >();

  for (const [bookId, val] of map.entries()) {
    finalMap.set(bookId, {
      averageRating: val.reviewsCount > 0 ? val.sumRating / val.reviewsCount : 0,
      reviewsCount: val.reviewsCount,
      totalBorrows: val.totalBorrows,
    });
  }

  return finalMap;
}

// GET /api/books
router.get('/', async (req, res) => {
  const search = String(req.query.search || '').trim().toLowerCase();
  const category = String(req.query.category || '').trim();
  const availability = String(req.query.availability || 'all').trim().toLowerCase();
  const sortBy = String(req.query.sortBy || 'title').trim().toLowerCase();
  const page = Math.max(1, Number.parseInt(String(req.query.page || '1'), 10) || 1);
  const limit = Math.min(
    100,
    Math.max(1, Number.parseInt(String(req.query.limit || '50'), 10) || 50)
  );

  const allBooksRows = await db.select().from(books);
  const statsMap = await getAllBookStatsMap();

  const categoriesSet = new Set<string>();
  for (const b of allBooksRows) {
    categoriesSet.add(b.category);
  }
  const categories = Array.from(categoriesSet).sort((a, b) => a.localeCompare(b, 'es'));

  let enriched: BookDTO[] = allBooksRows.map((b) =>
    formatBookDTO(b, statsMap.get(b.id))
  );

  if (search) {
    enriched = enriched.filter(
      (b) =>
        b.title.toLowerCase().includes(search) ||
        b.author.toLowerCase().includes(search) ||
        b.isbn.toLowerCase().includes(search) ||
        b.category.toLowerCase().includes(search) ||
        b.description.toLowerCase().includes(search)
    );
  }

  if (category && category !== 'all' && category !== 'Todas') {
    enriched = enriched.filter(
      (b) => b.category.toLowerCase() === category.toLowerCase()
    );
  }

  if (availability === 'available' || availability === 'disponible') {
    enriched = enriched.filter((b) => b.availableStock > 0);
  } else if (availability === 'out_of_stock' || availability === 'agotado') {
    enriched = enriched.filter((b) => b.availableStock <= 0);
  }

  enriched.sort((a, b) => {
    if (sortBy === 'rating') {
      if (b.averageRating !== a.averageRating) return b.averageRating - a.averageRating;
      return b.reviewsCount - a.reviewsCount;
    }
    if (sortBy === 'popular') {
      if (b.totalBorrows !== a.totalBorrows) return b.totalBorrows - a.totalBorrows;
      return b.averageRating - a.averageRating;
    }
    if (sortBy === 'recent') {
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    }
    return a.title.localeCompare(b.title, 'es');
  });

  const total = enriched.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const startIndex = (page - 1) * limit;
  const paginated = enriched.slice(startIndex, startIndex + limit);

  res.status(200).json({
    success: true,
    message: 'Catálogo de libros obtenido exitosamente.',
    data: paginated,
    meta: {
      page,
      limit,
      total,
      totalPages,
      categories,
    },
  });
});

// GET /api/books/categories
router.get('/categories', async (_req, res) => {
  const allBooksRows = await db.select().from(books);
  const categoryStats = new Map<
    string,
    { category: string; titlesCount: number; totalCopies: number; availableCopies: number }
  >();

  for (const b of allBooksRows) {
    const entry = categoryStats.get(b.category) || {
      category: b.category,
      titlesCount: 0,
      totalCopies: 0,
      availableCopies: 0,
    };
    entry.titlesCount += 1;
    entry.totalCopies += b.totalStock;
    entry.availableCopies += b.availableStock;
    categoryStats.set(b.category, entry);
  }

  const list = Array.from(categoryStats.values()).sort((a, b) =>
    a.category.localeCompare(b.category, 'es')
  );

  res.status(200).json({
    success: true,
    message: 'Categorías del catálogo obtenidas exitosamente.',
    data: list,
  });
});

// GET /api/books/:id/reviews
router.get('/:id/reviews', async (req, res) => {
  const bookId = String(req.params.id);
  const bookRows = await db.select().from(books).where(eq(books.id, bookId)).limit(1);
  if (bookRows.length === 0) {
    throw AppError.notFound('El libro solicitado no existe en el catálogo.');
  }

  const reviewRows = await db
    .select({
      review: reviews,
      authorName: user.name,
      authorRole: user.role,
    })
    .from(reviews)
    .innerJoin(user, eq(reviews.userId, user.id))
    .where(eq(reviews.bookId, bookId))
    .orderBy(desc(reviews.createdAt));

  const distribution: Record<1 | 2 | 3 | 4 | 5, number> = {
    1: 0,
    2: 0,
    3: 0,
    4: 0,
    5: 0,
  };

  let sum = 0;
  const formattedReviews: ReviewDTO[] = reviewRows.map((row) => {
    const r = row.review.rating as 1 | 2 | 3 | 4 | 5;
    if (distribution[r] !== undefined) {
      distribution[r] += 1;
    }
    sum += row.review.rating;

    return {
      id: row.review.id,
      userId: row.review.userId,
      bookId: row.review.bookId,
      rating: row.review.rating,
      comment: row.review.comment,
      createdAt: toIsoString(row.review.createdAt),
      updatedAt: toIsoString(row.review.updatedAt),
      user: {
        id: row.review.userId,
        name: row.authorName,
        role: row.authorRole === 'admin' ? 'admin' : 'student',
      },
    };
  });

  const reviewsCount = formattedReviews.length;
  const averageRating = reviewsCount > 0 ? Number((sum / reviewsCount).toFixed(1)) : 0;

  res.status(200).json({
    success: true,
    message: 'Reseñas del libro obtenidas exitosamente.',
    data: formattedReviews,
    summary: {
      averageRating,
      reviewsCount,
      distribution,
    },
  });
});

// GET /api/books/:id
router.get('/:id', async (req, res) => {
  const bookId = String(req.params.id);
  const bookRows = await db.select().from(books).where(eq(books.id, bookId)).limit(1);
  const b = bookRows[0];
  if (!b) {
    throw AppError.notFound('El libro solicitado no existe en el catálogo.');
  }

  const reviewRows = await db
    .select({
      review: reviews,
      authorName: user.name,
      authorRole: user.role,
    })
    .from(reviews)
    .innerJoin(user, eq(reviews.userId, user.id))
    .where(eq(reviews.bookId, bookId))
    .orderBy(desc(reviews.createdAt));

  const loanRows = await db
    .select({ id: loans.id, status: loans.status })
    .from(loans)
    .where(eq(loans.bookId, bookId));

  const totalBorrows = loanRows.filter((l) => l.status !== 'cancelled').length;

  const ratingDistribution: Record<1 | 2 | 3 | 4 | 5, number> = {
    1: 0,
    2: 0,
    3: 0,
    4: 0,
    5: 0,
  };

  let sumRating = 0;
  const formattedReviews: ReviewDTO[] = reviewRows.map((row) => {
    const ratingKey = row.review.rating as 1 | 2 | 3 | 4 | 5;
    if (ratingDistribution[ratingKey] !== undefined) {
      ratingDistribution[ratingKey] += 1;
    }
    sumRating += row.review.rating;

    return {
      id: row.review.id,
      userId: row.review.userId,
      bookId: row.review.bookId,
      rating: row.review.rating,
      comment: row.review.comment,
      createdAt: toIsoString(row.review.createdAt),
      updatedAt: toIsoString(row.review.updatedAt),
      user: {
        id: row.review.userId,
        name: row.authorName,
        role: row.authorRole === 'admin' ? 'admin' : 'student',
      },
    };
  });

  const reviewsCount = formattedReviews.length;
  const averageRating = reviewsCount > 0 ? sumRating / reviewsCount : 0;

  const bookDto = formatBookDTO(b, {
    averageRating,
    reviewsCount,
    totalBorrows,
  });

  res.status(200).json({
    success: true,
    message: 'Detalle del libro obtenido exitosamente.',
    data: {
      ...bookDto,
      reviews: formattedReviews,
      ratingDistribution,
    },
  });
});

// POST /api/books (Admin only)
router.post('/', requireAdmin, async (req, res) => {
  const parsed = createBookSchema.parse(req.body);
  const availableStock =
    parsed.availableStock !== undefined ? parsed.availableStock : parsed.totalStock;

  if (availableStock > parsed.totalStock) {
    throw AppError.invalidStockOperation(
      'El stock disponible no puede ser mayor que el stock total de copias.'
    );
  }

  const existingIsbn = await db
    .select({ id: books.id })
    .from(books)
    .where(eq(books.isbn, parsed.isbn))
    .limit(1);

  if (existingIsbn.length > 0) {
    throw AppError.duplicateIsbn();
  }

  const now = new Date();
  const newBook = {
    id: `book-${crypto.randomUUID().slice(0, 8)}`,
    title: parsed.title,
    author: parsed.author,
    category: parsed.category,
    isbn: parsed.isbn,
    description: parsed.description,
    coverImage: parsed.coverImage,
    totalStock: parsed.totalStock,
    availableStock,
    publishedYear: parsed.publishedYear ?? null,
    publisher: parsed.publisher ?? null,
    createdAt: now,
    updatedAt: now,
  };

  await db.insert(books).values(newBook);

  res.status(201).json({
    success: true,
    message: 'Libro agregado al catálogo exitosamente.',
    data: formatBookDTO(newBook),
  });
});

// PUT /api/books/:id (Admin only)
router.put('/:id', requireAdmin, async (req, res) => {
  const bookId = String(req.params.id);
  const parsed = updateBookSchema.parse(req.body);

  const existingRows = await db.select().from(books).where(eq(books.id, bookId)).limit(1);
  const existing = existingRows[0];
  if (!existing) {
    throw AppError.notFound('El libro que intentas actualizar no existe.');
  }

  if (parsed.isbn && parsed.isbn !== existing.isbn) {
    const duplicate = await db
      .select({ id: books.id })
      .from(books)
      .where(eq(books.isbn, parsed.isbn))
      .limit(1);
    if (duplicate.length > 0) {
      throw AppError.duplicateIsbn();
    }
  }

  const nextTotalStock = parsed.totalStock ?? existing.totalStock;
  let nextAvailableStock = parsed.availableStock ?? existing.availableStock;

  // If totalStock changed and availableStock was not explicitly provided, adjust availableStock proportionally
  if (parsed.totalStock !== undefined && parsed.availableStock === undefined) {
    const delta = parsed.totalStock - existing.totalStock;
    nextAvailableStock = Math.max(0, existing.availableStock + delta);
  }

  if (nextAvailableStock < 0 || nextAvailableStock > nextTotalStock) {
    throw AppError.invalidStockOperation(
      `El stock disponible (${nextAvailableStock}) debe estar entre 0 y el stock total (${nextTotalStock}).`
    );
  }

  const now = new Date();
  await db
    .update(books)
    .set({
      title: parsed.title ?? existing.title,
      author: parsed.author ?? existing.author,
      category: parsed.category ?? existing.category,
      isbn: parsed.isbn ?? existing.isbn,
      description: parsed.description ?? existing.description,
      coverImage: parsed.coverImage ?? existing.coverImage,
      totalStock: nextTotalStock,
      availableStock: nextAvailableStock,
      publishedYear:
        parsed.publishedYear !== undefined ? parsed.publishedYear : existing.publishedYear,
      publisher: parsed.publisher !== undefined ? parsed.publisher : existing.publisher,
      updatedAt: now,
    })
    .where(eq(books.id, bookId));

  const updatedRows = await db.select().from(books).where(eq(books.id, bookId)).limit(1);
  const statsMap = await getAllBookStatsMap();

  res.status(200).json({
    success: true,
    message: 'Inventario y datos del libro actualizados exitosamente.',
    data: formatBookDTO(updatedRows[0]!, statsMap.get(bookId)),
  });
});

// DELETE /api/books/:id (Admin only)
router.delete('/:id', requireAdmin, async (req, res) => {
  const bookId = String(req.params.id);
  const existingRows = await db.select().from(books).where(eq(books.id, bookId)).limit(1);
  if (existingRows.length === 0) {
    throw AppError.notFound('El libro que intentas eliminar no existe.');
  }

  const activeLoans = await db
    .select({ id: loans.id })
    .from(loans)
    .where(
      and(
        eq(loans.bookId, bookId),
        inArray(loans.status, ['requested', 'active', 'overdue'])
      )
    )
    .limit(1);

  if (activeLoans.length > 0) {
    throw AppError.invalidStockOperation(
      'No se puede eliminar un libro que tiene préstamos activos, solicitados o en mora.'
    );
  }

  await db.delete(books).where(eq(books.id, bookId));

  res.status(200).json({
    success: true,
    message: 'Libro eliminado del catálogo exitosamente.',
    data: { id: bookId },
  });
});

export default router;
