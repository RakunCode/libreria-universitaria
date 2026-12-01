export interface UserDTO {
  id: string;
  name: string;
  email: string;
  role: 'student' | 'admin';
  studentCode: string | null;
  image: string | null;
  isSanctioned: boolean;
  sanctionReason: string | null;
  activeLoansCount: number;
  overdueLoansCount: number;
  createdAt: string;
}

export interface BookDTO {
  id: string;
  title: string;
  author: string;
  category: string;
  isbn: string;
  description: string;
  coverImage: string;
  totalStock: number;
  availableStock: number;
  availabilityStatus: 'AVAILABLE' | 'OUT_OF_STOCK';
  availabilityLabel: 'Disponible' | 'Agotado';
  publishedYear: number | null;
  publisher: string | null;
  averageRating: number;
  reviewsCount: number;
  totalBorrows: number;
  createdAt: string;
  updatedAt: string;
}

export interface LoanDTO {
  id: string;
  userId: string;
  bookId: string;
  status: 'requested' | 'active' | 'returned' | 'overdue' | 'cancelled';
  statusLabel: 'Solicitado' | 'Activo' | 'Devuelto' | 'Atrasado' | 'Cancelado';
  requestedAt: string;
  deliveredAt: string | null;
  dueDate: string | null;
  returnedAt: string | null;
  loanPeriodDays: number;
  renewalCount: number;
  maxRenewals: number;
  canRenew: boolean;
  daysRemainingOrOverdue: number | null;
  notes: string | null;
  book?: {
    id: string;
    title: string;
    author: string;
    isbn: string;
    coverImage: string;
    category: string;
    availableStock: number;
  };
  user?: {
    id: string;
    name: string;
    email: string;
    studentCode: string | null;
    isSanctioned: boolean;
  };
}

export interface ReviewDTO {
  id: string;
  userId: string;
  bookId: string;
  rating: number;
  comment: string;
  createdAt: string;
  updatedAt: string;
  user: {
    id: string;
    name: string;
    role: 'student' | 'admin';
  };
}

export interface WishlistItemDTO {
  id: string;
  userId: string;
  bookId: string;
  createdAt: string;
  book: BookDTO;
}

const STATUS_LABELS: Record<string, LoanDTO['statusLabel']> = {
  requested: 'Solicitado',
  active: 'Activo',
  returned: 'Devuelto',
  overdue: 'Atrasado',
  cancelled: 'Cancelado',
};

export function toIsoString(val: Date | string | null | undefined): string {
  if (!val) return new Date().toISOString();
  if (val instanceof Date) return val.toISOString();
  return new Date(val).toISOString();
}

export function toNullableIsoString(val: Date | string | null | undefined): string | null {
  if (!val) return null;
  if (val instanceof Date) return val.toISOString();
  return new Date(val).toISOString();
}

export function formatBookDTO(
  rawBook: {
    id: string;
    title: string;
    author: string;
    category: string;
    isbn: string;
    description: string;
    coverImage: string;
    totalStock: number;
    availableStock: number;
    publishedYear: number | null;
    publisher: string | null;
    createdAt: Date | string;
    updatedAt: Date | string;
  },
  stats?: {
    averageRating?: number;
    reviewsCount?: number;
    totalBorrows?: number;
  }
): BookDTO {
  const isAvailable = rawBook.availableStock > 0;
  const avg = stats?.averageRating ?? 0;

  return {
    id: rawBook.id,
    title: rawBook.title,
    author: rawBook.author,
    category: rawBook.category,
    isbn: rawBook.isbn,
    description: rawBook.description,
    coverImage: rawBook.coverImage,
    totalStock: rawBook.totalStock,
    availableStock: rawBook.availableStock,
    availabilityStatus: isAvailable ? 'AVAILABLE' : 'OUT_OF_STOCK',
    availabilityLabel: isAvailable ? 'Disponible' : 'Agotado',
    publishedYear: rawBook.publishedYear ?? null,
    publisher: rawBook.publisher ?? null,
    averageRating: Number(avg.toFixed(1)),
    reviewsCount: stats?.reviewsCount ?? 0,
    totalBorrows: stats?.totalBorrows ?? 0,
    createdAt: toIsoString(rawBook.createdAt),
    updatedAt: toIsoString(rawBook.updatedAt),
  };
}

export function formatLoanDTO(
  rawLoan: {
    id: string;
    userId: string;
    bookId: string;
    status: string;
    requestedAt: Date | string;
    deliveredAt: Date | string | null;
    dueDate: Date | string | null;
    returnedAt: Date | string | null;
    loanPeriodDays: number;
    renewalCount: number;
    notes: string | null;
  },
  options?: {
    userIsSanctioned?: boolean;
    book?: LoanDTO['book'];
    user?: LoanDTO['user'];
  }
): LoanDTO {
  const now = new Date();
  const dueDateObj = rawLoan.dueDate ? new Date(rawLoan.dueDate) : null;

  let daysRemainingOrOverdue: number | null = null;
  if (dueDateObj && (rawLoan.status === 'active' || rawLoan.status === 'overdue')) {
    const diffMs = dueDateObj.getTime() - now.getTime();
    daysRemainingOrOverdue = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
  }

  const isNotExpired = dueDateObj ? dueDateObj.getTime() > now.getTime() : false;
  const userSanctioned = options?.userIsSanctioned ?? options?.user?.isSanctioned ?? false;

  const canRenew =
    rawLoan.status === 'active' &&
    isNotExpired &&
    rawLoan.renewalCount < 1 &&
    !userSanctioned;

  const normalizedStatus = (
    ['requested', 'active', 'returned', 'overdue', 'cancelled'].includes(rawLoan.status)
      ? rawLoan.status
      : 'requested'
  ) as LoanDTO['status'];

  return {
    id: rawLoan.id,
    userId: rawLoan.userId,
    bookId: rawLoan.bookId,
    status: normalizedStatus,
    statusLabel: STATUS_LABELS[normalizedStatus] || 'Solicitado',
    requestedAt: toIsoString(rawLoan.requestedAt),
    deliveredAt: toNullableIsoString(rawLoan.deliveredAt),
    dueDate: toNullableIsoString(rawLoan.dueDate),
    returnedAt: toNullableIsoString(rawLoan.returnedAt),
    loanPeriodDays: rawLoan.loanPeriodDays,
    renewalCount: rawLoan.renewalCount,
    maxRenewals: 1,
    canRenew,
    daysRemainingOrOverdue,
    notes: rawLoan.notes ?? null,
    ...(options?.book ? { book: options.book } : {}),
    ...(options?.user ? { user: options.user } : {}),
  };
}
