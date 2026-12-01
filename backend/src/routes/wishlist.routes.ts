import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { and, desc, eq } from 'drizzle-orm';
import { db } from '../db/index.js';
import { books, wishlists } from '../db/schema.js';
import { AppError } from '../errors/AppError.js';
import { requireAuth } from '../middlewares/auth.middleware.js';
import { getAllBookStatsMap } from './books.routes.js';
import { formatBookDTO, toIsoString, type WishlistItemDTO } from '../utils/dto.js';

const router = Router();

const wishlistBodySchema = z.object({
  bookId: z
    .string({ message: 'El identificador del libro (bookId) es obligatorio.' })
    .trim()
    .min(1, 'Debes especificar el libro.'),
});

// GET /api/wishlist
router.get('/', requireAuth, async (req, res) => {
  const userId = req.authUser!.id;

  const rows = await db
    .select({
      wishlist: wishlists,
      book: books,
    })
    .from(wishlists)
    .innerJoin(books, eq(wishlists.bookId, books.id))
    .where(eq(wishlists.userId, userId))
    .orderBy(desc(wishlists.createdAt));

  const statsMap = await getAllBookStatsMap();

  const items: WishlistItemDTO[] = rows.map((r) => ({
    id: r.wishlist.id,
    userId: r.wishlist.userId,
    bookId: r.wishlist.bookId,
    createdAt: toIsoString(r.wishlist.createdAt),
    book: formatBookDTO(r.book, statsMap.get(r.book.id)),
  }));

  res.status(200).json({
    success: true,
    message: 'Lista de deseos obtenida exitosamente.',
    data: items,
  });
});

// POST /api/wishlist/toggle
router.post('/toggle', requireAuth, async (req, res) => {
  const userId = req.authUser!.id;
  const { bookId } = wishlistBodySchema.parse(req.body);

  const bookRows = await db
    .select({ id: books.id, title: books.title })
    .from(books)
    .where(eq(books.id, bookId))
    .limit(1);
  if (bookRows.length === 0) {
    throw AppError.notFound('El libro especificado no existe en el catálogo.');
  }

  const existing = await db
    .select({ id: wishlists.id })
    .from(wishlists)
    .where(and(eq(wishlists.userId, userId), eq(wishlists.bookId, bookId)))
    .limit(1);

  if (existing.length > 0) {
    await db.delete(wishlists).where(eq(wishlists.id, existing[0]!.id));
    res.status(200).json({
      success: true,
      message: 'Libro removido de tu lista de deseos.',
      data: {
        inWishlist: false,
        bookId,
      },
    });
    return;
  }

  await db.insert(wishlists).values({
    id: `wish-${crypto.randomUUID().slice(0, 8)}`,
    userId,
    bookId,
    createdAt: new Date(),
  });

  res.status(201).json({
    success: true,
    message: 'Libro guardado en tu lista de deseos.',
    data: {
      inWishlist: true,
      bookId,
    },
  });
});

// POST /api/wishlist
router.post('/', requireAuth, async (req, res) => {
  const userId = req.authUser!.id;
  const { bookId } = wishlistBodySchema.parse(req.body);

  const bookRows = await db.select().from(books).where(eq(books.id, bookId)).limit(1);
  const targetBook = bookRows[0];
  if (!targetBook) {
    throw AppError.notFound('El libro especificado no existe en el catálogo.');
  }

  const existing = await db
    .select()
    .from(wishlists)
    .where(and(eq(wishlists.userId, userId), eq(wishlists.bookId, bookId)))
    .limit(1);

  const statsMap = await getAllBookStatsMap();

  if (existing.length > 0) {
    const item = existing[0]!;
    res.status(200).json({
      success: true,
      message: 'El libro ya se encuentra en tu lista de deseos.',
      data: {
        id: item.id,
        userId: item.userId,
        bookId: item.bookId,
        createdAt: toIsoString(item.createdAt),
        book: formatBookDTO(targetBook, statsMap.get(targetBook.id)),
      } satisfies WishlistItemDTO,
    });
    return;
  }

  const now = new Date();
  const newItem = {
    id: `wish-${crypto.randomUUID().slice(0, 8)}`,
    userId,
    bookId,
    createdAt: now,
  };

  await db.insert(wishlists).values(newItem);

  res.status(201).json({
    success: true,
    message: 'Libro agregado a tu lista de deseos exitosamente.',
    data: {
      id: newItem.id,
      userId: newItem.userId,
      bookId: newItem.bookId,
      createdAt: toIsoString(newItem.createdAt),
      book: formatBookDTO(targetBook, statsMap.get(targetBook.id)),
    } satisfies WishlistItemDTO,
  });
});

// DELETE /api/wishlist/:bookId
router.delete('/:bookId', requireAuth, async (req, res) => {
  const userId = req.authUser!.id;
  const bookId = String(req.params.bookId);

  await db
    .delete(wishlists)
    .where(and(eq(wishlists.userId, userId), eq(wishlists.bookId, bookId)));

  res.status(200).json({
    success: true,
    message: 'Libro removido de tu lista de deseos.',
    data: {
      bookId,
      removed: true,
    },
  });
});

export default router;
