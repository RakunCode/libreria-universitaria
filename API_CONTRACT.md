# Contrato de API y Especificación Técnica (`libreria-universitaria`)

Este documento define el contrato exacto entre `backend` (Express + Drizzle + PostgreSQL + Better Auth + Zod) y `frontend` (Astro + TailwindCSS + Axios).

---

## 1. Puertos y URLs Base
- **Backend URL**: `http://localhost:4000`
- **API Base URL**: `http://localhost:4000/api`
- **Better Auth Base URL**: `http://localhost:4000/api/auth`
- **Frontend URL**: `http://localhost:4321`

---

## 2. Formato Estándar de Respuestas (Exception Handler Profesional)

### Respuesta Exitosa (`200 OK` / `201 Created`)
```json
{
  "success": true,
  "message": "Operación realizada exitosamente",
  "data": {},
  "meta": {
    "page": 1,
    "limit": 12,
    "total": 24,
    "totalPages": 2
  }
}
```

### Respuesta de Error (Exception Handler Global)
Cualquier error (Zod, Drizzle/PostgreSQL, Better Auth, Reglas de Negocio, 404, 500) devuelve siempre:
```json
{
  "success": false,
  "error": {
    "code": "USER_SANCTIONED",
    "message": "Tu cuenta está sancionada por tener préstamos en mora. Devuelve los libros atrasados para desbloquear tu cuenta.",
    "statusCode": 403,
    "details": [
      {
        "field": "campoOpcional",
        "message": "Detalle de validación específico"
      }
    ],
    "timestamp": "2026-10-21T15:20:00.000Z",
    "path": "/api/loans/request"
  }
}
```

### Códigos de Error de Negocio Estándar (`error.code`)
- `VALIDATION_ERROR` (400): Error de validación de Zod (incluye `details` con `{ field, message }`).
- `UNAUTHORIZED` (401): No ha iniciado sesión o sesión expirada.
- `FORBIDDEN` (403): No tiene permisos de Administrador/Bibliotecario (`role !== 'admin'`).
- `USER_SANCTIONED` (403): Usuario bloqueado/sancionado por tener al menos 1 préstamo en estado `overdue`.
- `NOT_FOUND` (404): Recurso no encontrado (libro, préstamo, reseña, usuario).
- `BOOK_OUT_OF_STOCK` (409): Copias disponibles igual a 0 (`availableStock <= 0`).
- `DUPLICATE_BOOK_LOAN` (409): El usuario ya tiene una solicitud o préstamo activo/en mora para el mismo libro.
- `MAX_SIMULTANEOUS_LOANS` (422): El estudiante ya alcanzó el límite máximo de 3 libros prestados/solicitados simultáneamente.
- `LOAN_NOT_RENEWABLE_STATUS` (400): El préstamo no está en estado `active` o ya venció su `dueDate`.
- `MAX_RENEWALS_REACHED` (422): El préstamo ya fue renovado 1 vez (`renewalCount >= 1`).
- `DUPLICATE_REVIEW` (409): El usuario ya publicó una reseña para este libro.
- `DUPLICATE_ISBN` (409): Ya existe un libro con ese código ISBN.
- `INVALID_STOCK_OPERATION` (400): Operación de stock inválida.

---

## 3. Modelos de Datos Expuestos en la API

### `UserDTO`
```ts
interface UserDTO {
  id: string;
  name: string;
  email: string;
  role: 'student' | 'admin';
  studentCode?: string | null;
  image?: string | null;
  isSanctioned: boolean;
  sanctionReason?: string | null;
  activeLoansCount?: number;
  overdueLoansCount?: number;
  createdAt: string;
}
```

### `BookDTO`
```ts
interface BookDTO {
  id: string;
  title: string;
  author: string;
  category: string;
  isbn: string;
  description: string;
  coverImage: string;
  totalStock: number;
  availableStock: number;
  availabilityStatus: 'AVAILABLE' | 'OUT_OF_STOCK'; // Disponible (>0) | Agotado (0)
  availabilityLabel: 'Disponible' | 'Agotado';
  publishedYear?: number | null;
  publisher?: string | null;
  averageRating: number; // 0 a 5 (ej. 4.6)
  reviewsCount: number;
  totalBorrows?: number;
  createdAt: string;
  updatedAt: string;
}
```

### `LoanDTO`
```ts
interface LoanDTO {
  id: string;
  userId: string;
  bookId: string;
  status: 'requested' | 'active' | 'returned' | 'overdue' | 'cancelled';
  statusLabel: 'Solicitado' | 'Activo' | 'Devuelto' | 'Atrasado' | 'Cancelado';
  requestedAt: string;
  deliveredAt: string | null;
  dueDate: string | null;
  returnedAt: string | null;
  loanPeriodDays: number; // 7 o 14
  renewalCount: number; // 0 o 1
  maxRenewals: number; // 1
  canRenew: boolean; // Calculado según reglas del Módulo 4 y 5
  daysRemainingOrOverdue: number | null; // Positivo = días restantes, Negativo = días de atraso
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
```

### `WishlistItemDTO`
```ts
interface WishlistItemDTO {
  id: string;
  userId: string;
  bookId: string;
  createdAt: string;
  book: BookDTO;
}
```

### `ReviewDTO`
```ts
interface ReviewDTO {
  id: string;
  userId: string;
  bookId: string;
  rating: number; // 1 a 5
  comment: string;
  createdAt: string;
  updatedAt: string;
  user: {
    id: string;
    name: string;
    role: 'student' | 'admin';
  };
}
```

---

## 4. Endpoints del Backend

### 4.1. Módulo 1: Usuarios y Autenticación (`better-auth` + Endpoints de Sesión)
- `ALL /api/auth/*`: Handler oficial de `better-auth` (`toNodeHandler(auth)`).
- `POST /api/users/register`:
  - Body: `{ name: string, email: string, password: string, studentCode?: string }`
  - Registra estudiante mediante `better-auth`, inicia sesión y devuelve `{ user: UserDTO, token: string }`.
- `POST /api/users/login`:
  - Body: `{ email: string, password: string }`
  - Autentica mediante `better-auth`, sincroniza sanciones del usuario y devuelve `{ user: UserDTO, token: string }`.
- `POST /api/users/logout`:
  - Cierra la sesión actual en `better-auth`.
- `GET /api/users/me`:
  - Requiere autenticación (por Cookie de `better-auth` o Header `Authorization: Bearer <token>`).
  - Sincroniza préstamos vencidos del usuario y retorna `{ user: UserDTO, wishlistBookIds: string[], activeLoanBookIds: string[] }`.
- `GET /api/users/demo-accounts`:
  - Público. Devuelve las credenciales de demostración (`admin@universidad.edu` y estudiantes de prueba) para facilitar el acceso rápido desde la UI de login.

### 4.2. Módulo 2: Catálogo e Inventario de Libros
- `GET /api/books`:
  - Público. Query params: `search`, `category`, `availability` (`all` | `available` | `out_of_stock`), `sortBy` (`title` | `recent` | `popular` | `rating`), `page`, `limit`.
  - Devuelve `{ data: BookDTO[], meta: { page, limit, total, totalPages, categories: string[] } }`.
- `GET /api/books/categories`:
  - Público. Devuelve lista de categorías con su conteo de libros y disponibilidad.
- `GET /api/books/:id`:
  - Público. Devuelve `{ data: BookDTO & { reviews: ReviewDTO[], ratingDistribution: Record<1|2|3|4|5, number> } }`.
- `POST /api/books` (`requireAdmin`):
  - Body validado con Zod: `{ title, author, category, isbn, description, coverImage, totalStock, availableStock?, publishedYear?, publisher? }`.
- `PUT /api/books/:id` (`requireAdmin`):
  - Actualiza atributos del libro y ajusta `totalStock` / `availableStock` coherentemente.
- `DELETE /api/books/:id` (`requireAdmin`):
  - Elimina un libro (validando que no tenga préstamos activos/en mora sin devolver).

### 4.3. Módulo 3 y 4: Préstamos, Ciclo de Vida y Renovaciones
- `GET /api/loans/my` (`requireAuth`):
  - Sincroniza automáticamente préstamos vencidos (`active` -> `overdue`) y estado de sanción.
  - Query opcional: `status` (`all` | `requested` | `active` | `overdue` | `returned`).
  - Devuelve `{ data: LoanDTO[], summary: { activeCount, requestedCount, overdueCount, returnedCount, maxAllowed: 3, isSanctioned: boolean, sanctionReason: string | null } }`.
- `POST /api/loans/request` (`requireAuth`):
  - Body: `{ bookId: string, notes?: string }`
  - Reglas aplicadas:
    1. Sincroniza mora/sanciones del estudiante.
    2. Rechaza si el estudiante está sancionado (`USER_SANCTIONED`).
    3. Rechaza si el estudiante ya tiene 3 préstamos abiertos (`requested`, `active`, `overdue`) (`MAX_SIMULTANEOUS_LOANS`).
    4. Rechaza si el estudiante ya tiene un préstamo abierto del mismo libro (`DUPLICATE_BOOK_LOAN`).
    5. Rechaza si `book.availableStock <= 0` (`BOOK_OUT_OF_STOCK`).
    6. Crea préstamo en estado `requested`.
- `POST /api/loans/:id/renew` (`requireAuth`):
  - Reglas aplicadas (Módulo 4):
    1. Sincroniza mora/sanciones del estudiante.
    2. Rechaza si el estudiante está sancionado (`USER_SANCTIONED`).
    3. Rechaza si el préstamo no está en estado `active` o su `dueDate` ya venció (`LOAN_NOT_RENEWABLE_STATUS`).
    4. Rechaza si `renewalCount >= 1` (`MAX_RENEWALS_REACHED`).
    5. Extiende `dueDate` sumando `loanPeriodDays` (periodo idéntico al original) e incrementa `renewalCount = 1`.
- `POST /api/loans/:id/cancel` (`requireAuth`):
  - Permite cancelar una solicitud en estado `requested` antes de que sea entregada.

### 4.4. Módulo 6: Lista de Deseos (Wishlist / Favoritos)
- `GET /api/wishlist` (`requireAuth`):
  - Devuelve `{ data: WishlistItemDTO[] }` con el estado actual de stock (`availableStock`, `availabilityStatus`) de cada libro para que el estudiante vea de inmediato si un libro agotado volvió a estar disponible.
- `POST /api/wishlist/toggle` (`requireAuth`):
  - Body: `{ bookId: string }`
  - Si ya está en la wishlist lo remueve, si no está lo agrega. Devuelve `{ data: { inWishlist: boolean, bookId: string } }`.
- `POST /api/wishlist` (`requireAuth`):
  - Body: `{ bookId: string }` -> Agrega libro a la wishlist.
- `DELETE /api/wishlist/:bookId` (`requireAuth`):
  - Remueve libro de la wishlist.

### 4.5. Módulo 7: Reseñas y Comentarios
- `GET /api/books/:id/reviews` (Público):
  - Devuelve `{ data: ReviewDTO[], summary: { averageRating: number, reviewsCount: number, distribution: Record<1|2|3|4|5, number> } }`.
- `POST /api/reviews` (`requireAuth`):
  - Body: `{ bookId: string, rating: number (1..5), comment: string }`
  - Regla de control de duplicados: 1 sola reseña por usuario por libro (`DUPLICATE_REVIEW` si ya existe).
- `PUT /api/reviews/:id` (`requireAuth`):
  - Body: `{ rating: number (1..5), comment: string }`
  - Edita la reseña propia del usuario.
- `DELETE /api/reviews/:id` (`requireAuth`):
  - Elimina la reseña propia (o cualquier reseña si es `admin`).

### 4.6. Módulo 5 y 8: Administración, Control Operativo, Sanciones y Reportes (`requireAdmin`)
- `GET /api/admin/dashboard` (`requireAdmin`):
  - Sincroniza todos los préstamos vencidos y sanciones antes de calcular.
  - Devuelve métricas completas:
    ```ts
    {
      metrics: {
        totalActiveLoans: number;
        totalRequestedLoans: number;
        totalOverdueLoans: number;
        totalReturnedLoans: number;
        totalBooksTitleCount: number;
        totalPhysicalCopies: number;
        availablePhysicalCopies: number;
        sanctionedUsersCount: number;
      };
      overdueUsers: Array<{
        user: UserDTO;
        overdueLoans: LoanDTO[];
      }>;
      popularBooks: Array<{
        book: BookDTO;
        totalLoansCount: number;
        activeLoansCount: number;
      }>;
      recentLoans: LoanDTO[];
    }
    ```
- `GET /api/admin/loans` (`requireAdmin`):
  - Query: `status`, `search`, `userId`, `bookId`.
  - Lista todos los préstamos para gestión de biblioteca.
- `POST /api/admin/loans/:id/deliver` (`requireAdmin`):
  - Body: `{ loanPeriodDays?: 7 | 14, notes?: string }` (por defecto 14 días).
  - Aprueba un préstamo `requested`, disminuye `availableStock` en 1, pasa a `active` y fija `deliveredAt` y `dueDate`.
- `POST /api/admin/loans/manual` (`requireAdmin`):
  - Body: `{ userId: string, bookId: string, loanPeriodDays?: 7 | 14, notes?: string }`
  - Registra la apertura y entrega física directa de un préstamo en mostrador para un estudiante (validando sanción, límite de 3 préstamos, unicidad y stock), disminuyendo `availableStock` en 1.
- `POST /api/admin/loans/:id/return` (`requireAdmin`):
  - Body: `{ notes?: string }`
  - Registra la devolución física de un préstamo `active` o `overdue`, incrementa `availableStock` en 1, cambia el estado a `returned` y **levanta automáticamente la sanción del estudiante** si ya no tiene otros libros pendientes fuera de plazo.
- `GET /api/admin/users` (`requireAdmin`):
  - Lista todos los usuarios con su estado de sanción (`isSanctioned`), cantidad de préstamos activos y en mora.
- `POST /api/admin/sanctions/sync` (`requireAdmin`):
  - Ejecuta sincronización global de préstamos atrasados y bloqueos/desbloqueos automáticos.
