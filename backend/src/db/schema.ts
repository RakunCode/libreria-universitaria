import {
  pgTable,
  text,
  integer,
  boolean,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

// ============================================================================
// 1. MÓDULO DE USUARIOS Y AUTENTICACIÓN (Compatible con Better Auth + Dominio)
// ============================================================================

export const user = pgTable('user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('email_verified').notNull().default(false),
  image: text('image'),
  role: text('role').notNull().default('student'), // 'student' | 'admin'
  studentCode: text('student_code'),
  isSanctioned: boolean('is_sanctioned').notNull().default(false),
  sanctionReason: text('sanction_reason'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});

export const session = pgTable('session', {
  id: text('id').primaryKey(),
  expiresAt: timestamp('expires_at').notNull(),
  token: text('token').notNull().unique(),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  userId: text('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
});

export const account = pgTable('account', {
  id: text('id').primaryKey(),
  accountId: text('account_id').notNull(),
  providerId: text('provider_id').notNull(),
  userId: text('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
  accessToken: text('access_token'),
  refreshToken: text('refresh_token'),
  idToken: text('id_token'),
  accessTokenExpiresAt: timestamp('access_token_expires_at'),
  refreshTokenExpiresAt: timestamp('refresh_token_expires_at'),
  scope: text('scope'),
  password: text('password'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});

export const verification = pgTable('verification', {
  id: text('id').primaryKey(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: timestamp('expires_at').notNull(),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

// ============================================================================
// 2. MÓDULO DE CATÁLOGO E INVENTARIO DE LIBROS
// ============================================================================

export const books = pgTable('books', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  author: text('author').notNull(),
  category: text('category').notNull(),
  isbn: text('isbn').notNull().unique(),
  description: text('description').notNull(),
  coverImage: text('cover_image').notNull(),
  totalStock: integer('total_stock').notNull().default(1),
  availableStock: integer('available_stock').notNull().default(1),
  publishedYear: integer('published_year'),
  publisher: text('publisher'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});

// ============================================================================
// 3 & 4. MÓDULO DE PRÉSTAMOS, CICLO DE VIDA Y RENOVACIÓN
// ============================================================================

export const loans = pgTable('loans', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
  bookId: text('book_id')
    .notNull()
    .references(() => books.id, { onDelete: 'cascade' }),
  status: text('status').notNull().default('requested'), // 'requested' | 'active' | 'returned' | 'overdue' | 'cancelled'
  requestedAt: timestamp('requested_at').notNull().defaultNow(),
  deliveredAt: timestamp('delivered_at'),
  dueDate: timestamp('due_date'),
  returnedAt: timestamp('returned_at'),
  loanPeriodDays: integer('loan_period_days').notNull().default(14),
  renewalCount: integer('renewal_count').notNull().default(0),
  notes: text('notes'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});

// ============================================================================
// 6. MÓDULO DE LISTA DE DESEOS (WISHLIST / FAVORITOS)
// ============================================================================

export const wishlists = pgTable(
  'wishlists',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    bookId: text('book_id')
      .notNull()
      .references(() => books.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [uniqueIndex('wishlists_user_book_idx').on(table.userId, table.bookId)]
);

// ============================================================================
// 7. MÓDULO DE RESEÑAS Y COMENTARIOS
// ============================================================================

export const reviews = pgTable(
  'reviews',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    bookId: text('book_id')
      .notNull()
      .references(() => books.id, { onDelete: 'cascade' }),
    rating: integer('rating').notNull(), // 1..5
    comment: text('comment').notNull(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [uniqueIndex('reviews_user_book_idx').on(table.userId, table.bookId)]
);

export const schema = {
  user,
  session,
  account,
  verification,
  books,
  loans,
  wishlists,
  reviews,
};
