import axios, { type AxiosError, type AxiosInstance } from 'axios';

// ============================================================================
// TIPOS Y CONTRATOS DTO (Sincronizados con API_CONTRACT.md)
// ============================================================================

export type UserRole = 'student' | 'admin';

export interface UserDTO {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  studentCode?: string | null;
  image?: string | null;
  isSanctioned: boolean;
  sanctionReason?: string | null;
  activeLoansCount?: number;
  overdueLoansCount?: number;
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
  publishedYear?: number | null;
  publisher?: string | null;
  averageRating: number;
  reviewsCount: number;
  totalBorrows?: number;
  createdAt: string;
  updatedAt: string;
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
    role: UserRole;
  };
}

export interface BookDetailDTO extends BookDTO {
  reviews: ReviewDTO[];
  ratingDistribution: Record<1 | 2 | 3 | 4 | 5, number>;
}

export type LoanStatus = 'requested' | 'active' | 'returned' | 'overdue' | 'cancelled';

export interface LoanDTO {
  id: string;
  userId: string;
  bookId: string;
  status: LoanStatus;
  statusLabel: 'Solicitado' | 'Activo' | 'Devuelto' | 'Atrasado' | 'Cancelado' | string;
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
    studentCode?: string | null;
    isSanctioned: boolean;
  };
}

export interface WishlistItemDTO {
  id: string;
  userId: string;
  bookId: string;
  createdAt: string;
  book: BookDTO;
}

export interface ValidationFieldError {
  field?: string;
  message: string;
}

export interface BackendErrorPayload {
  success: false;
  error: {
    code: string;
    message: string;
    statusCode: number;
    details?: ValidationFieldError[];
    timestamp?: string;
    path?: string;
  };
}

// ============================================================================
// CLASE DE RESOLUCIÓN DEL EXCEPTION HANDLER (ApiError)
// ============================================================================

const ERROR_CODE_TITLES: Record<string, string> = {
  VALIDATION_ERROR: 'Error de validación en el formulario',
  UNAUTHORIZED: 'Sesión requerida o expirada',
  FORBIDDEN: 'Acceso restringido a Bibliotecarios',
  USER_SANCTIONED: 'Cuenta Sancionada por Mora Académica',
  NOT_FOUND: 'Recurso no encontrado',
  BOOK_OUT_OF_STOCK: 'Ejemplar sin stock disponible',
  DUPLICATE_BOOK_LOAN: 'Préstamo duplicado no permitido',
  MAX_SIMULTANEOUS_LOANS: 'Límite de 3 préstamos simultáneos alcanzado',
  LOAN_NOT_RENEWABLE_STATUS: 'Préstamo no elegible para renovación',
  MAX_RENEWALS_REACHED: 'Límite máximo de 1 renovación alcanzado',
  DUPLICATE_REVIEW: 'Ya publicaste una reseña para este libro',
  DUPLICATE_ISBN: 'Código ISBN duplicado en el catálogo',
  INVALID_STOCK_OPERATION: 'Operación de inventario no válida',
  NETWORK_ERROR: 'Error de conexión con el servidor',
};

export class ApiError extends Error {
  public readonly code: string;
  public readonly statusCode: number;
  public readonly details: ValidationFieldError[];
  public readonly path?: string;
  public readonly timestamp?: string;

  constructor(params: {
    code: string;
    message: string;
    statusCode: number;
    details?: ValidationFieldError[];
    path?: string;
    timestamp?: string;
  }) {
    super(params.message);
    this.name = 'ApiError';
    this.code = params.code;
    this.statusCode = params.statusCode;
    this.details = params.details || [];
    this.path = params.path;
    this.timestamp = params.timestamp;
  }

  public getTitle(): string {
    return ERROR_CODE_TITLES[this.code] || 'Aviso del Sistema Bibliotecario';
  }

  public getUserMessage(): string {
    return this.message || 'Ocurrió un error inesperado al procesar la solicitud.';
  }

  public getFieldErrors(): Record<string, string> {
    const map: Record<string, string> = {};
    for (const item of this.details) {
      if (item.field) {
        map[item.field] = item.message;
      }
    }
    return map;
  }

  public isSanctionedError(): boolean {
    return this.code === 'USER_SANCTIONED';
  }

  public isAuthError(): boolean {
    return this.code === 'UNAUTHORIZED' || this.statusCode === 401;
  }
}

// ============================================================================
// SISTEMA GLOBAL DE NOTIFICACIONES TOAST
// ============================================================================

export type ToastType = 'success' | 'error' | 'warning' | 'info';

export interface ToastOptions {
  type: ToastType;
  title: string;
  message: string;
  code?: string;
  details?: ValidationFieldError[];
  durationMs?: number;
}

export function showToast(options: ToastOptions): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('biblio:toast', { detail: options }));
}

// ============================================================================
// GESTIÓN DE SESIÓN Y ESTADO REACTIVO EN EL CLIENTE
// ============================================================================

const TOKEN_KEY = 'biblio_token';
const USER_KEY = 'biblio_user';
const WISHLIST_IDS_KEY = 'biblio_wishlist_ids';
const ACTIVE_LOAN_IDS_KEY = 'biblio_active_loan_ids';

export function getStoredToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem(TOKEN_KEY);
}

export function getStoredUser(): UserDTO | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? (JSON.parse(raw) as UserDTO) : null;
  } catch {
    return null;
  }
}

export function getStoredWishlistIds(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(WISHLIST_IDS_KEY);
    return raw ? (JSON.parse(raw) as string[]) : [];
  } catch {
    return [];
  }
}

export function getStoredActiveLoanBookIds(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(ACTIVE_LOAN_IDS_KEY);
    return raw ? (JSON.parse(raw) as string[]) : [];
  } catch {
    return [];
  }
}

export function setAuthSession(
  user: UserDTO,
  token?: string | null,
  wishlistBookIds?: string[],
  activeLoanBookIds?: string[]
): void {
  if (typeof window === 'undefined') return;
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  }
  localStorage.setItem(USER_KEY, JSON.stringify(user));
  if (Array.isArray(wishlistBookIds)) {
    localStorage.setItem(WISHLIST_IDS_KEY, JSON.stringify(wishlistBookIds));
  }
  if (Array.isArray(activeLoanBookIds)) {
    localStorage.setItem(ACTIVE_LOAN_IDS_KEY, JSON.stringify(activeLoanBookIds));
  }
  window.dispatchEvent(
    new CustomEvent('biblio:auth-change', {
      detail: {
        user,
        wishlistBookIds: getStoredWishlistIds(),
        activeLoanBookIds: getStoredActiveLoanBookIds(),
      },
    })
  );
}

export function clearAuthSession(): void {
  if (typeof window === 'undefined') return;
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
  localStorage.removeItem(WISHLIST_IDS_KEY);
  localStorage.removeItem(ACTIVE_LOAN_IDS_KEY);
  window.dispatchEvent(
    new CustomEvent('biblio:auth-change', {
      detail: { user: null, wishlistBookIds: [], activeLoanBookIds: [] },
    })
  );
}

// ============================================================================
// INSTANCIA AXIOS E INTERCEPTORES DEL EXCEPTION HANDLER
// ============================================================================

function resolveApiBaseUrl(): string {
  const configuredUrl =
    typeof import.meta !== 'undefined' &&
    (import.meta as unknown as { env?: Record<string, string> }).env?.PUBLIC_API_URL;

  if (configuredUrl && configuredUrl.trim().length > 0) {
    return configuredUrl.trim();
  }

  if (typeof window !== 'undefined' && window.location?.hostname) {
    return `${window.location.protocol}//${window.location.hostname}:4000/api`;
  }

  return 'http://localhost:4000/api';
}

const API_BASE_URL = resolveApiBaseUrl();

export const apiClient: AxiosInstance = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true,
  timeout: 15000,
  headers: {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  },
});

apiClient.interceptors.request.use((config) => {
  const token = getStoredToken();
  if (token && config.headers) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

apiClient.interceptors.response.use(
  (response) => response,
  (error: AxiosError<BackendErrorPayload>) => {
    const silent = Boolean((error.config as unknown as { silentErrorToast?: boolean })?.silentErrorToast);
    let apiError: ApiError;

    if (error.response && error.response.data && error.response.data.error) {
      const errData = error.response.data.error;
      apiError = new ApiError({
        code: errData.code || 'API_ERROR',
        message: errData.message || 'Error al procesar la solicitud.',
        statusCode: errData.statusCode || error.response.status || 500,
        details: errData.details || [],
        path: errData.path,
        timestamp: errData.timestamp,
      });
    } else if (error.request) {
      apiError = new ApiError({
        code: 'NETWORK_ERROR',
        message:
          'No se pudo conectar con el servidor de la Biblioteca Universitaria (http://localhost:4000). Verifica que el backend esté en ejecución.',
        statusCode: 0,
      });
    } else {
      apiError = new ApiError({
        code: 'CLIENT_ERROR',
        message: error.message || 'Error desconocido en el cliente.',
        statusCode: 400,
      });
    }

    // Si el backend informa que el usuario está sancionado, actualizamos el estado local inmediatamente
    if (apiError.isSanctionedError()) {
      const currentUser = getStoredUser();
      if (currentUser && !currentUser.isSanctioned) {
        currentUser.isSanctioned = true;
        currentUser.sanctionReason = apiError.getUserMessage();
        setAuthSession(currentUser);
      }
    }

    if (!silent) {
      showToast({
        type: apiError.isSanctionedError() ? 'warning' : 'error',
        title: apiError.getTitle(),
        message: apiError.getUserMessage(),
        code: apiError.code,
        details: apiError.details,
        durationMs: apiError.details.length > 0 || apiError.isSanctionedError() ? 7500 : 5500,
      });
    }

    return Promise.reject(apiError);
  }
);

// ============================================================================
// SERVICIOS DE API POR MÓDULO DE NEGOCIO
// ============================================================================

export const AuthAPI = {
  async login(email: string, password: string) {
    const { data } = await apiClient.post('/users/login', { email, password });
    const payload = data.data || data;
    setAuthSession(
      payload.user,
      payload.token,
      payload.wishlistBookIds || [],
      payload.activeLoanBookIds || []
    );
    return payload as { user: UserDTO; token: string };
  },

  async register(input: { name: string; email: string; password: string }) {
    const { data } = await apiClient.post('/users/register', input);
    const payload = data.data || data;
    setAuthSession(payload.user, payload.token, [], []);
    return payload as { user: UserDTO; token: string };
  },

  async updateProfile(input: {
    name: string;
    email: string;
    currentPassword?: string;
    newPassword?: string;
  }) {
    const { data } = await apiClient.put('/users/me', input);
    const payload = data.data || data;
    if (payload?.user) {
      setAuthSession(
        payload.user,
        undefined,
        payload.wishlistBookIds || getStoredWishlistIds(),
        payload.activeLoanBookIds || getStoredActiveLoanBookIds()
      );
    }
    return {
      user: payload.user as UserDTO,
      message: data.message || 'Perfil actualizado correctamente.',
    };
  },

  async logout() {
    try {
      await apiClient.post('/users/logout', {}, { silentErrorToast: true } as Record<string, unknown>);
    } finally {
      clearAuthSession();
    }
  },

  async fetchMe(silent = true) {
    const { data } = await apiClient.get('/users/me', {
      silentErrorToast: silent,
    } as Record<string, unknown>);
    const payload = data.data || data;
    if (payload?.user) {
      setAuthSession(
        payload.user,
        undefined,
        payload.wishlistBookIds || [],
        payload.activeLoanBookIds || []
      );
    }
    return payload as {
      user: UserDTO;
      wishlistBookIds: string[];
      activeLoanBookIds: string[];
    };
  },
};

export const BooksAPI = {
  async list(params?: {
    search?: string;
    category?: string;
    availability?: 'all' | 'available' | 'out_of_stock';
    sortBy?: 'title' | 'recent' | 'popular' | 'rating';
    page?: number;
    limit?: number;
  }) {
    const { data } = await apiClient.get('/books', { params });
    return {
      books: (data.data || []) as BookDTO[],
      meta: (data.meta || {
        page: 1,
        limit: 24,
        total: (data.data || []).length,
        totalPages: 1,
        categories: [],
      }) as {
        page: number;
        limit: number;
        total: number;
        totalPages: number;
        categories?: string[];
      },
    };
  },

  async getCategories() {
    const { data } = await apiClient.get('/books/categories', {
      silentErrorToast: true,
    } as Record<string, unknown>);
    return data.data || [];
  },

  async getById(id: string) {
    const { data } = await apiClient.get(`/books/${id}`);
    return (data.data || data) as BookDetailDTO;
  },

  async create(payload: Partial<BookDTO>) {
    const { data } = await apiClient.post('/books', payload);
    return (data.data || data) as BookDTO;
  },

  async update(id: string, payload: Partial<BookDTO>) {
    const { data } = await apiClient.put(`/books/${id}`, payload);
    return (data.data || data) as BookDTO;
  },

  async remove(id: string) {
    const { data } = await apiClient.delete(`/books/${id}`);
    return data;
  },
};

export const LoansAPI = {
  async getMyLoans(status?: string) {
    const { data } = await apiClient.get('/loans/my', {
      params: status && status !== 'all' ? { status } : undefined,
    });
    const loans = (data.data || []) as LoanDTO[];
    const summary = data.summary || data.meta?.summary || {
      activeCount: loans.filter((l) => l.status === 'active').length,
      requestedCount: loans.filter((l) => l.status === 'requested').length,
      overdueCount: loans.filter((l) => l.status === 'overdue').length,
      returnedCount: loans.filter((l) => l.status === 'returned').length,
      maxAllowed: 3,
      isSanctioned: loans.some((l) => l.status === 'overdue'),
      sanctionReason: null,
    };
    return { loans, summary };
  },

  async requestLoan(bookId: string, notes?: string) {
    const { data } = await apiClient.post('/loans/request', { bookId, notes });
    return {
      loan: (data.data || data) as LoanDTO,
      message: data.message || 'Solicitud de préstamo registrada correctamente.',
    };
  },

  async renewLoan(loanId: string) {
    const { data } = await apiClient.post(`/loans/${loanId}/renew`);
    return {
      loan: (data.data || data) as LoanDTO,
      message: data.message || 'Préstamo renovado exitosamente por un periodo adicional.',
    };
  },

  async cancelLoan(loanId: string) {
    const { data } = await apiClient.post(`/loans/${loanId}/cancel`);
    return {
      loan: (data.data || data) as LoanDTO,
      message: data.message || 'Solicitud de préstamo cancelada.',
    };
  },
};

export const WishlistAPI = {
  async list() {
    const { data } = await apiClient.get('/wishlist');
    const items = (data.data || []) as WishlistItemDTO[];
    const ids = items.map((item) => item.bookId || item.book?.id).filter(Boolean);
    const user = getStoredUser();
    if (user) {
      setAuthSession(user, undefined, ids);
    }
    return items;
  },

  async toggle(bookId: string) {
    const { data } = await apiClient.post('/wishlist/toggle', { bookId });
    const result = (data.data || data) as { inWishlist: boolean; bookId: string };
    const currentIds = new Set(getStoredWishlistIds());
    if (result.inWishlist) {
      currentIds.add(bookId);
    } else {
      currentIds.delete(bookId);
    }
    const user = getStoredUser();
    if (user) {
      setAuthSession(user, undefined, Array.from(currentIds));
    }
    return {
      ...result,
      message:
        data.message ||
        (result.inWishlist
          ? 'Libro guardado en tu Lista de Deseos.'
          : 'Libro removido de tu Lista de Deseos.'),
    };
  },

  async remove(bookId: string) {
    const { data } = await apiClient.delete(`/wishlist/${bookId}`);
    const currentIds = getStoredWishlistIds().filter((id) => id !== bookId);
    const user = getStoredUser();
    if (user) {
      setAuthSession(user, undefined, currentIds);
    }
    return data;
  },
};

export const ReviewsAPI = {
  async getByBook(bookId: string) {
    const { data } = await apiClient.get(`/books/${bookId}/reviews`);
    return {
      reviews: (data.data || []) as ReviewDTO[],
      summary: data.summary || data.meta || {
        averageRating: 0,
        reviewsCount: 0,
        distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
      },
    };
  },

  async create(payload: { bookId: string; rating: number; comment: string }) {
    const { data } = await apiClient.post('/reviews', payload);
    return {
      review: (data.data || data) as ReviewDTO,
      message: data.message || 'Reseña publicada exitosamente.',
    };
  },

  async update(reviewId: string, payload: { rating: number; comment: string }) {
    const { data } = await apiClient.put(`/reviews/${reviewId}`, payload);
    return {
      review: (data.data || data) as ReviewDTO,
      message: data.message || 'Reseña actualizada correctamente.',
    };
  },

  async remove(reviewId: string) {
    const { data } = await apiClient.delete(`/reviews/${reviewId}`);
    return {
      message: data.message || 'Reseña eliminada.',
    };
  },
};

export const AdminAPI = {
  async getDashboard() {
    const { data } = await apiClient.get('/admin/dashboard');
    return data.data || data;
  },

  async getLoans(params?: { status?: string; search?: string; userId?: string; bookId?: string }) {
    const { data } = await apiClient.get('/admin/loans', { params });
    return (data.data || []) as LoanDTO[];
  },

  async deliverLoan(loanId: string, payload: { loanPeriodDays: 7 | 14; notes?: string }) {
    const { data } = await apiClient.post(`/admin/loans/${loanId}/deliver`, payload);
    return {
      loan: (data.data || data) as LoanDTO,
      message: data.message || 'Libro entregado físicamente. Stock actualizado.',
    };
  },

  async returnLoan(loanId: string, payload?: { notes?: string }) {
    const { data } = await apiClient.post(`/admin/loans/${loanId}/return`, payload || {});
    return {
      loan: (data.data || data) as LoanDTO,
      message:
        data.message ||
        'Devolución registrada. Stock incrementado y sanciones verificadas.',
    };
  },

  async createManualLoan(payload: {
    userId: string;
    bookId: string;
    loanPeriodDays: 7 | 14;
    notes?: string;
  }) {
    const { data } = await apiClient.post('/admin/loans/manual', payload);
    return {
      loan: (data.data || data) as LoanDTO,
      message: data.message || 'Préstamo manual en mostrador registrado y entregado.',
    };
  },

  async getUsers() {
    const { data } = await apiClient.get('/admin/users');
    return (data.data || []) as UserDTO[];
  },

  async syncSanctions() {
    const { data } = await apiClient.post('/admin/sanctions/sync');
    return {
      result: data.data || data,
      message: data.message || 'Sincronización de préstamos vencidos y sanciones completada.',
    };
  },
};

// ============================================================================
// UTILIDADES DE FORMATO Y ESCAPE SEGURO PARA EL DOM
// ============================================================================

export function escapeHtml(str: unknown): string {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export function formatDate(isoString?: string | null, includeTime = false): string {
  if (!isoString) return '-';
  try {
    const date = new Date(isoString);
    if (isNaN(date.getTime())) return '-';
    return new Intl.DateTimeFormat('es-ES', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      ...(includeTime ? { hour: '2-digit', minute: '2-digit' } : {}),
    }).format(date);
  } catch {
    return '-';
  }
}

export function renderStarsHtml(rating: number): string {
  const rounded = Math.round(Number(rating || 0) * 2) / 2;
  let html = '<span class="inline-flex items-center gap-0.5 text-[#fa6400]">';
  for (let i = 1; i <= 5; i++) {
    if (i <= Math.floor(rounded)) {
      html += `<svg class="w-4 h-4 fill-[#fa6400] text-[#fa6400]" viewBox="0 0 20 20"><path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z"/></svg>`;
    } else {
      html += `<svg class="w-4 h-4 fill-[#e5e5e5] text-[#808080]" viewBox="0 0 20 20"><path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z"/></svg>`;
    }
  }
  html += '</span>';
  return html;
}
