# Guía Técnica del Equipo — Explicación del Código Backend y Frontend
**Proyecto:** Plataforma Web para la Gestión de Biblioteca Universitaria (ULT)  
**Equipo de Desarrollo:** Getdabel, Enmanuel, Karel y Lázaro  
**Tutor:** Eric Michel Villavicencio Reyes  

---

## 1. Visión General de la Arquitectura (Cómo se conectan las piezas)

El sistema está dividido en **3 contenedores principales** orquestados con `docker-compose.yml`:

1. **Base de Datos (`db` — PostgreSQL 17):** Guarda las 8 tablas del sistema (`user`, `session`, `account`, `verification`, `books`, `loans`, `wishlists`, `reviews`).
2. **Backend (`backend/` — Node.js + Express 5 + TypeScript + Drizzle ORM):** Expone la API REST en el puerto `4000` bajo el prefijo `/api`. Aquí viven todas las reglas de negocio (inventario de libros, límite de 3 préstamos, renovaciones, sanciones automáticas por atraso y seguridad de roles).
3. **Frontend (`frontend/` — Astro 6 + Tailwind CSS 4 + Axios + Nginx):** Construye las pantallas con estética editorial inspirada en *Penguin Random House*. En producción, **Nginx** sirve las páginas en el puerto `8080` y redirige automáticamente cualquier petición `/api/*` hacia `http://backend:4000/api/*`.

---

## 2. Explicación del Backend (`backend/src/`) — Archivo por Archivo y Función por Función

### 2.1. Arranque y Configuración Principal

| Archivo | Función / Elemento | ¿Qué hace exactamente? (Explicación sencilla) |
| :--- | :--- | :--- |
| `src/server.ts` | `bootstrap()` | Es el punto de entrada del servidor. Primero llama a `initializeDatabase()` para asegurar que las 8 tablas e índices existan en PostgreSQL y luego levanta el servidor HTTP de Express en el puerto `4000`. |
| `src/app.ts` | `createApp()` | Crea y configura la aplicación Express: activa `helmet` (cabeceras de seguridad), configura `cors` (para permitir cookies y cabeceras `Authorization`), monta Better Auth en `/api/auth/*splat`, define `GET /api/health` y conecta los 6 módulos de rutas (`/api/users`, `/api/books`, `/api/loans`, `/api/wishlist`, `/api/reviews`, `/api/admin`). Al final registra los middlewares de rutas no encontradas (`notFoundHandler`) y de errores (`errorHandler`). |

---

### 2.2. Base de Datos y Esquema Relacional (`src/db/`)

| Archivo | Función / Tabla | ¿Qué hace exactamente? |
| :--- | :--- | :--- |
| `src/db/index.ts` | `db`, `pool`, `pgliteClient` | Configura la conexión a la base de datos con **Drizzle ORM**. Tiene un diseño inteligente dual: en producción o Docker se conecta a **PostgreSQL 17** mediante `pg.Pool`; en pruebas automatizadas (`NODE_ENV=test`) o si se activa `USE_PGLITE=true`, usa **PGlite** (PostgreSQL embebido en memoria/archivo) para que los tests corran sin necesitar un servidor externo. |
| `src/db/init.ts` | `initializeDatabase()` | Ejecuta sentencias SQL `CREATE TABLE IF NOT EXISTS` y `CREATE UNIQUE INDEX IF NOT EXISTS` para las 8 tablas del sistema. Garantiza que la base de datos quede lista automáticamente al arrancar el contenedor. |
| `src/db/schema.ts` | Tablas `user`, `session`, `account`, `verification` | Tablas de identidad y sesiones compatibles con **Better Auth**. En `user` se agregaron 4 columnas clave de nuestro dominio: `role` (`'student'` o `'admin'`), `studentCode` (carné universitario), `isSanctioned` (`boolean`) y `sanctionReason` (`text`). |
| `src/db/schema.ts` | Tabla `books` | Representa el catálogo de libros. Guarda `title`, `author`, `category`, `isbn` (único), `description`, `coverImage`, `publisher`, `publishedYear`, `totalStock` (inventario físico total) y `availableStock` (ejemplares disponibles hoy en estantería). |
| `src/db/schema.ts` | Tabla `loans` | Representa los préstamos. Vincula `userId` y `bookId`, y guarda `status` (`requested`, `active`, `overdue`, `returned`, `cancelled`), las 4 fechas del ciclo (`requestedAt`, `deliveredAt`, `dueDate`, `returnedAt`), el plazo `loanPeriodDays` (`7` o `14`), el contador `renewalCount` (`0` o `1`) y `notes`. |
| `src/db/schema.ts` | Tablas `wishlists` y `reviews` | `wishlists` guarda los libros favoritos de cada estudiante; `reviews` guarda la calificación de `1` a `5` estrellas y el comentario. Ambas tienen un **índice único compuesto** por `(user_id, book_id)` para impedir duplicados. |
| `src/db/seed.ts` | `seedDatabase()` | Carga los datos iniciales de demostración: 1 administrador (`admin@universidad.edu`), 3 estudiantes (incluyendo a `sancionado@universidad.edu` con un préstamo vencido), 16 libros académicos, préstamos en todos los estados, favoritos y reseñas. |

---

### 2.3. Autenticación, Seguridad y Manejo de Errores (`src/lib/`, `src/middlewares/`, `src/errors/`)

| Archivo | Función / Clase | ¿Qué hace exactamente? |
| :--- | :--- | :--- |
| `src/lib/auth.ts` | `auth = betterAuth(...)` | Inicializa el motor **Better Auth** conectado a Drizzle ORM. Activa el login por correo y contraseña (`minPasswordLength: 6`, `maxPasswordLength: 128`) y declara los campos personalizados del usuario (`role`, `studentCode`, `isSanctioned`, `sanctionReason`). |
| `src/middlewares/auth.middleware.ts` | `resolveAuthenticatedUser(req)` | **Función clave para explicar en defensa:** Resuelve quién es el usuario actual mediante una estrategia **dual**: 1) Primero revisa si viene la cabecera `Authorization: Bearer <token>` y busca ese token en la tabla `session` verificando que no haya expirado (`expiresAt > now`). 2) Si no viene cabecera Bearer, consulta la cookie firmada `httpOnly` mediante `auth.api.getSession()`. |
| `src/middlewares/auth.middleware.ts` | `requireAuth(req, res, next)` | Middleware que bloquea el paso con error `401 UNAUTHORIZED` si el usuario no ha iniciado sesión. Si está autenticado, inyecta `req.user` y `req.session`. |
| `src/middlewares/auth.middleware.ts` | `optionalAuth(req, res, next)` | Middleware usado en el catálogo público (`GET /api/books`). Si el visitante es anónimo lo deja pasar; si es un estudiante logueado, adjunta `req.user` para que el catálogo sepa qué libros están en su lista de deseos (`inUserWishlist`). |
| `src/middlewares/auth.middleware.ts` | `requireAdmin(req, res, next)` | Middleware que exige sesión iniciada **y** que `req.user.role === 'admin'`. Si un estudiante intenta llamar a una ruta administrativa, responde `403 FORBIDDEN`. |
| `src/errors/AppError.ts` | Clase `AppError` | Clase personalizada de errores de negocio con métodos fábrica semánticos: `AppError.userSanctioned()`, `AppError.bookOutOfStock()`, `AppError.maxSimultaneousLoans()`, `AppError.duplicateBookLoan()`, `AppError.loanRenewalNotAllowed()`, `AppError.conflict()`, etc. |
| `src/middlewares/errorHandler.ts` | `errorHandler(...)` | Captura cualquier excepción del backend. Si es un `AppError`, devuelve su código HTTP y código semántico; si es un `ZodError` de validación de formulario, extrae todos los errores campo por campo (`details`); y si es un error nativo de PostgreSQL (`23505` duplicado o `23503` clave foránea), lo traduce a un mensaje claro en español. |

---

### 2.4. Servicio de Sanciones y Formateadores DTO (`src/services/`, `src/utils/`)

| Archivo | Función | ¿Qué hace exactamente? |
| :--- | :--- | :--- |
| `src/services/sanction.service.ts` | `syncUserSanctions(userId)` | **El corazón disciplinario del sistema:** 1) Busca todos los préstamos del usuario que estén en estado `'active'` pero cuya fecha límite (`dueDate`) ya pasó, y los cambia automáticamente a `'overdue'` (vencido). 2) Cuenta cuántos préstamos vencidos, activos y solicitados tiene el estudiante. 3) Si `overdueCount > 0`, marca al usuario con `isSanctioned = true` y escribe el motivo en `sanctionReason`. Si `overdueCount === 0` (porque ya devolvió el libro), pone `isSanctioned = false` y limpia el motivo, **rehabilitando al estudiante al instante**. |
| `src/services/sanction.service.ts` | `syncAllSanctions()` | Ejecuta la sincronización de préstamos vencidos y sanciones para **todos** los usuarios de la biblioteca de una sola vez (usado al abrir el dashboard de administración o al pulsar el botón «Sincronizar sanciones»). |
| `src/utils/dto.ts` | `formatBookDTO(...)` | Transforma una fila de la tabla `books` en el objeto JSON que consume el frontend, agregando la calificación promedio (`averageRating`), el total de reseñas (`reviewsCount`) y si el libro está en la lista de deseos del lector (`inUserWishlist`). |
| `src/utils/dto.ts` | `formatLoanDTO(...)` | Transforma un préstamo en JSON y calcula en tiempo real dos propiedades fundamentales para la interfaz: `daysRemainingOrOverdue` (días que faltan para vencer, o negativo si ya está atrasado) y `canRenew` (`true` solo si está activo, no ha vencido, el usuario no está sancionado y `renewalCount < 1`). |

---

### 2.5. Controladores y Rutas de la API (`src/routes/`)

#### A. Módulo de Usuarios y Perfil (`src/routes/users.routes.ts`)
* `buildUserDTO(userId)`: Sincroniza primero las sanciones del usuario con `syncUserSanctions(userId)` y devuelve su perfil completo junto con el conteo de sus préstamos (`active`, `requested`, `overdue`, `totalOpen`).
* `POST /api/users/register`: Valida nombre, correo, contraseña y código estudiantil (`studentCode`) con Zod, registra la cuenta en Better Auth, guarda el carné y el rol `'student'`, y devuelve el token de sesión.
* `POST /api/users/login`: Verifica correo y contraseña con Better Auth, propaga la cookie de sesión y devuelve el perfil actualizado y el token Bearer.
* `POST /api/users/logout`: Elimina la sesión actual de la tabla `session` en PostgreSQL y limpia la cookie del navegador.
* `GET /api/users/me`: Devuelve el perfil actualizado del usuario autenticado y su estado de sanción en tiempo real.
* `PUT /api/users/me` y `PATCH /api/users/me` (`handleUpdateProfile`): Permite actualizar nombre, código estudiantil o cambiar la contraseña (verificando primero que `currentPassword` sea correcta mediante `auth.api.changePassword`).

#### B. Módulo de Catálogo de Libros (`src/routes/books.routes.ts`)
* `getAllBookStatsMap()`: Ejecuta una consulta agregada SQL (`AVG` y `COUNT`) sobre la tabla `reviews` para obtener el promedio de estrellas de cada libro de forma eficiente.
* `GET /api/books`: Lista el catálogo paginado con búsqueda por texto (`title`, `author`, `isbn`), filtro por categoría (`category`), filtro de solo disponibles (`available = true`, es decir `availableStock > 0`) y ordenamiento dinámico.
* `GET /api/books/categories`: Devuelve todas las categorías académicas junto con cuántos títulos y cuántos ejemplares disponibles tiene cada una.
* `GET /api/books/:id` y `GET /api/books/:id/reviews`: Devuelve la ficha completa de un libro, sus reseñas con autor, si el estudiante actual tiene un préstamo activo de ese libro (`userActiveLoan`) y si ya escribió una reseña (`userReview`).
* `POST /api/books` *(Solo Admin)*: Crea un libro nuevo validando que el ISBN no exista y que `availableStock <= totalStock`.
* `PUT /api/books/:id` *(Solo Admin)*: Edita un libro. Si el administrador cambia `totalStock`, recalcula proporcionalmente `availableStock` (`existing.availableStock + stockDiff`) sin permitir valores negativos ni mayores al total.
* `DELETE /api/books/:id` *(Solo Admin)*: Elimina un libro del catálogo, pero antes comprueba en la tabla `loans` que no tenga ningún préstamo abierto (`requested`, `active` u `overdue`). Si lo tiene, bloquea el borrado con error `409 CONFLICT`.

#### C. Módulo de Préstamos del Estudiante (`src/routes/loans.routes.ts`)
* `GET /api/loans/my`: Sincroniza las sanciones del lector y devuelve todos sus préstamos ordenados del más reciente al más antiguo, con contadores por estado.
* `POST /api/loans/request`: Permite al estudiante solicitar un libro por `7` o `14` días. Valida **6 reglas en orden**:
  1. Que el usuario no sea administrador.
  2. Que el estudiante no esté sancionado (`isSanctioned === false`).
  3. Que el libro exista en la base de datos.
  4. Que el estudiante no tenga ya solicitado o prestado ese mismo libro (`DUPLICATE_BOOK_LOAN`).
  5. Que el estudiante tenga menos de 3 préstamos abiertos en total (`MAX_SIMULTANEOUS_LOANS`).
  6. Que el libro tenga stock disponible (`availableStock > 0`, `BOOK_OUT_OF_STOCK`).
  *Nota clave:* La solicitud crea el préstamo en estado `'requested'` **sin descontar aún el stock físico**, porque el descuento ocurre cuando el bibliotecario entrega el libro en mano.
* `POST /api/loans/:id/renew`: Permite prorrogar un préstamo activo. Verifica que pertenezca al estudiante, que esté `'active'`, que no haya vencido (`dueDate >= now`), que el estudiante no esté sancionado y que `renewalCount < 1`. Extiende `dueDate` sumándole `loanPeriodDays` (`7` o `14` días) e incrementa `renewalCount` a `1`.
* `POST /api/loans/:id/cancel`: Permite al estudiante cancelar su propia solicitud mientras siga en estado `'requested'`.

#### D. Módulo de Lista de Deseos (`src/routes/wishlist.routes.ts`)
* `GET /api/wishlist`: Devuelve los libros guardados por el estudiante, indicando si actualmente tienen stock disponible y si alguno estaba agotado y **ya volvió a estar disponible** (`newlyAvailableCount`).
* `POST /api/wishlist/toggle`: Si el libro ya estaba en la lista de deseos del estudiante lo quita (`inWishlist: false`); si no estaba, lo agrega (`inWishlist: true`).
* `POST /api/wishlist` y `DELETE /api/wishlist/:bookId`: Operaciones explícitas para añadir o quitar un libro de favoritos.

#### E. Módulo de Reseñas y Calificaciones (`src/routes/reviews.routes.ts`)
* `POST /api/reviews`: Publica una reseña (`rating` de 1 a 5 y `comment`). Verifica que el usuario no haya reseñado antes ese mismo libro y devuelve el nuevo promedio de estrellas actualizado.
* `PUT /api/reviews/:id`: Permite al autor de una reseña modificar su puntuación o comentario.
* `DELETE /api/reviews/:id`: Permite borrar la reseña tanto a su propio autor como a un Administrador (moderación).

#### F. Módulo de Administración Bibliotecaria (`src/routes/admin.routes.ts`)
* `GET /api/admin/dashboard`: Sincroniza todas las sanciones y devuelve las métricas globales de la biblioteca (total de títulos, ejemplares totales, disponibles y prestados, conteo de préstamos por estado, estudiantes sancionados, lista de préstamos vencidos prioritarios y los 5 libros más solicitados).
* `GET /api/admin/loans`: Lista todos los préstamos del sistema con filtros por estado (`requested`, `active`, `overdue`, `returned`, `cancelled`), por usuario o por búsqueda textual (nombre, correo, carné, título o ISBN).
* `POST /api/admin/loans/:id/deliver`: **Entrega física en sala.** Verifica que el préstamo esté `'requested'`, que el estudiante no esté sancionado y que `availableStock > 0`. Descuenta 1 unidad de `availableStock`, cambia el estado a `'active'`, registra `deliveredAt = now` y calcula `dueDate = now + loanPeriodDays`.
* `POST /api/admin/loans/manual`: **Préstamo presencial directo.** Permite al bibliotecario entregar un libro en el mostrador a un estudiante sin que este haya hecho solicitud previa en la web. Verifica las mismas reglas (sin sanción, menos de 3 préstamos abiertos, sin libro duplicado y `availableStock > 0`), descuenta 1 de `availableStock` y crea el préstamo directamente en estado `'active'`.
* `POST /api/admin/loans/:id/return`: **Devolución física y rehabilitación.** Cambia el préstamo (`active` u `overdue`) a `'returned'`, registra `returnedAt = now`, incrementa `availableStock` en `+1` (sin pasar nunca de `totalStock`) y ejecuta `syncUserSanctions(loan.userId)` para **levantar automáticamente la sanción** si el estudiante ya no debe más libros vencidos.
* `GET /api/admin/users`: Lista el directorio de estudiantes con búsqueda por nombre, correo o carné, filtro de sancionados y conteo de préstamos abiertos de cada uno.
* `POST /api/admin/sanctions/sync`: Dispara manualmente `syncAllSanctions()` y devuelve el resumen de cuentas actualizadas.

---

## 3. Explicación del Frontend (`frontend/src/`) — Archivo por Archivo y Función por Función

### 3.1. Cliente HTTP y Estado de Sesión (`src/lib/api.ts`)

Este archivo es el puente único entre todas las pantallas de Astro y el Backend:

| Función / Objeto | ¿Qué hace exactamente? |
| :--- | :--- |
| `resolveApiBaseUrl()` | Decide a qué URL llamar: en el navegador en producción (puerto `8080` con Nginx) usa ruta relativa `''` para que las peticiones vayan a `/api/...` en el mismo origen; en desarrollo local (`localhost:4321`) apunta a `http://localhost:4000`. |
| `apiClient` (Axios) | Instancia de Axios con dos interceptores: el **interceptor de petición** lee el token de `localStorage` y lo inyecta en `Authorization: Bearer <token>`; el **interceptor de respuesta** transforma cualquier fallo HTTP en una instancia tipada de `ApiError` con su código semántico y detalles de validación. |
| `getStoredUser()`, `setAuthSession()`, `clearAuthSession()` | Guardan o limpian los datos del usuario y su token en `localStorage` (`biblio_auth_token` y `biblio_auth_user`) y disparan el evento global `window.dispatchEvent(new CustomEvent('biblio:auth-change'))` para que la barra de navegación y las páginas se actualicen al instante. |
| `showToast(message, type, title)` | Dispara el evento `biblio:toast` para mostrar notificaciones flotantes elegantes (`success`, `error`, `warning`, `info`) en la esquina inferior derecha. |
| `AuthAPI`, `BooksAPI`, `LoansAPI`, `WishlistAPI`, `ReviewsAPI`, `AdminAPI` | Objetos agrupadores con métodos asíncronos tipados para cada endpoint del backend (por ejemplo, `BooksAPI.list(params)`, `LoansAPI.request(bookId, days)`, `AdminAPI.deliverLoan(id, payload)`). |
| `escapeHtml()`, `formatDate()`, `renderStarsHtml()` | Utilidades de presentación para sanear texto contra XSS antes de inyectarlo en el DOM, formatear fechas en español (`14 mar 2026`) y dibujar las 5 estrellas de calificación en SVG. |

---

### 3.2. Layout Maestro y Aislamiento de Roles (`src/layouts/MainLayout.astro`)

* **Diseño Editorial:** Configura las fuentes serif (`Merriweather`/`Georgia`) y sans-serif (`Plus Jakarta Sans`/`Inter`), la barra superior en negro y blanco con acento naranja `#FA6400`, el banner global de sanción (`#global-sanction-banner`) y el contenedor de notificaciones toast.
* **`updateNavbarUI(user)`:** Actualiza dinámicamente los botones de la barra superior según quién esté conectado:
  * **Regla de aislamiento estricto del Administrador:** Si `user.role === 'admin'` y la ruta actual no es `/admin`, redirige inmediatamente a `/admin` (`window.location.replace('/admin')`) y oculta todos los enlaces de estudiante (`Catálogo`, `Mis Préstamos`, `Lista de Deseos`).
  * **Vista de Estudiante:** Muestra sus enlaces de lectura, su código estudiantil, la insignia «Sancionado» (si `user.isSanctioned === true`) y el banner superior rojo explicando el motivo de la sanción.
* **`verifySessionWithBackend()`:** Al cargar cualquier página, consulta `AuthAPI.me()` en segundo plano para refrescar el estado real del usuario (por ejemplo, si el bibliotecario acaba de entregarle o recibirle un libro) o cerrar la sesión si el token expiró.

---

### 3.3. Páginas de la Aplicación (`src/pages/`)

| Página | Funciones Clave en el Script Cliente | ¿Qué hace la pantalla? |
| :--- | :--- | :--- |
| `index.astro` (Catálogo Principal) | `loadCategories()`, `loadBooks()`, `renderBookCard()`, `openQuickLoanModal()`, `syncUrlParams()` | Muestra la portada editorial con estadísticas rápidas, buscador instantáneo con *debounce* (320 ms), píldoras de categorías, filtro de «Solo disponibles hoy», ordenamiento, tarjetas de libros con botón de corazón (favoritos) y modal rápido para solicitar préstamo a 7 o 14 días. |
| `libro.astro` (Ficha Técnica y Reseñas) | `loadBookDetail()`, `renderActionArea()`, `renderReviewsList()`, `openReviewModal()` | Muestra la portada en alta resolución, metadatos ISBN/editorial/año, stock disponible vs. total, botón de solicitud de préstamo (que se deshabilita automáticamente si el lector está sancionado, ya tiene ese libro o alcanzó 3 préstamos), botón de lista de deseos y el módulo completo para publicar, editar o eliminar reseñas de 1 a 5 estrellas. |
| `login.astro` y `registro.astro` | Manejo de formularios + botones de acceso rápido (`fillDemoCredentials`) | Permiten iniciar sesión o crear una cuenta de estudiante validando correo, contraseña y carné estudiantil. Al autenticar, redirigen a `/admin` si es Administrador o al catálogo si es Estudiante. |
| `mis-prestamos.astro` (Panel del Estudiante) | `loadLoans()`, `renderLoanCard()`, `openRenewModal()`, `openCancelModal()` | Muestra 5 contadores (Abiertos, Activos, Solicitados, Vencidos y Devueltos), pestañas de filtrado y el listado detallado de préstamos con barra visual de cupo (`X/3`), alerta de días restantes o de atraso, botón de **Renovar (+7d / +14d)** y botón de **Cancelar solicitud**. |
| `lista-de-deseos.astro` (Favoritos) | `loadWishlist()`, `renderWishlistCard()`, `openWishLoanModal()` | Muestra los libros guardados por el estudiante. Si un libro que estaba agotado vuelve a tener ejemplares (`availableStock > 0`), muestra un banner verde y la insignia **«¡Ya disponible!»** para pedirlo en préstamo con un clic. |
| `perfil.astro` (Perfil del Estudiante) | `populateProfileUI()`, guardado de datos y cambio de contraseña | Permite al estudiante consultar su estatus disciplinario (Cuenta Habilitada o Sancionada por Mora), actualizar su nombre y código de carné, y cambiar su contraseña actual. |
| `admin.astro` (Consola del Bibliotecario) | `loadDashboard()`, `loadAdminLoans()`, `loadAdminBooks()`, `loadAdminUsers()`, `loadAdminProfile()`, `lockBodyScroll()`, `unlockBodyScroll()` | Consola integral exclusiva para el Administrador dividida en **5 pestañas**:<br>1. **Resumen Operativo:** KPIs, tabla de préstamos vencidos prioritarios y top 5 libros más solicitados.<br>2. **Gestión de Préstamos:** Filtro por estado, botón **Aprobar y Entregar** (`deliverLoan`), botón **Registrar Devolución** (`returnLoan`) y modal de **Préstamo Manual en Sala** (`createManualLoan`).<br>3. **Gestión de Catálogo:** Buscador y tabla CRUD para crear, editar stock/metadatos y eliminar libros.<br>4. **Estudiantes y Sanciones:** Directorio estudiantil con filtro de sancionados y botón de sincronización global.<br>5. **Mi Perfil:** Edición de nombre y contraseña del propio administrador sin salir de `/admin`. |

---

## 4. Guía Rápida para la Defensa del Equipo (Preguntas Frecuentes del Tribunal)

1. **¿Dónde se descuenta y dónde se recupera el stock de un libro?**
   * Al **solicitar en línea** (`POST /api/loans/request`), el préstamo queda en estado `'requested'` y **no** descuenta stock todavía.
   * El stock (`availableStock`) se descuenta en `-1` únicamente cuando el administrador **entrega físicamente** el libro (`POST /api/admin/loans/:id/deliver` o `POST /api/admin/loans/manual`).
   * El stock se recupera en `+1` cuando el administrador registra la **devolución física** (`POST /api/admin/loans/:id/return`), asegurando siempre que `availableStock <= totalStock`.
2. **¿Cómo funcionan las sanciones automáticas?**
   * La función `syncUserSanctions(userId)` en `backend/src/services/sanction.service.ts` compara la fecha actual con `dueDate`. Si un préstamo `'active'` ya venció, lo pasa a `'overdue'` y activa `user.isSanctioned = true`. Cuando el administrador registra la devolución en mostrador, `syncUserSanctions` vuelve a correr y, al ver `overdueCount === 0`, cambia `isSanctioned = false` automáticamente.
3. **¿Cómo se evita que un estudiante pida más libros de los permitidos?**
   * En `backend/src/routes/loans.routes.ts`, antes de insertar el préstamo se suman `requestedLoansCount + activeLoansCount + overdueCount`. Si el total es `>= 3`, se lanza `AppError.maxSimultaneousLoans()` (HTTP `422`). Además, se comprueba que no tenga otro préstamo abierto del mismo `bookId` (HTTP `409`).
4. **¿Cómo se comunican el Frontend y el Backend en Docker?**
   * En `docker-compose.yml`, el contenedor `frontend` ejecuta **Nginx 1.27** (`frontend/nginx.conf`). Nginx sirve el HTML/CSS/JS compilado de Astro en el puerto `8080` y redirige todas las llamadas `/api/` mediante `proxy_pass http://backend:4000/api/;`. Así el navegador trabaja bajo un mismo origen y no sufre bloqueos de cookies ni de CORS.
