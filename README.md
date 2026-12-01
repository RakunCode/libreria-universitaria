# Sistema de Gestión de Biblioteca Universitaria (`libreria-universitaria`)

Plataforma integral full-stack para la gestión académica y operativa de una Biblioteca Universitaria, desarrollada con **Express 5**, **Drizzle ORM**, **PostgreSQL**, **Better Auth**, **Zod**, **Astro** y **Axios**.

---

## Arquitectura del Proyecto

```text
libreria-universitaria/
├── REQUERIMIENTOS.md      # Orden original y especificación de reglas de negocio
├── PROGRESO.md            # Registro detallado de avance con checkboxes [x] / [ ]
├── API_CONTRACT.md        # Contrato de API, DTOs y códigos del Exception Handler
├── docker-compose.yml     # Contenedor PostgreSQL 17 listo para producción/desarrollo
├── backend/               # API RESTful con Express 5, Drizzle ORM, Better Auth y Zod
└── frontend/              # Aplicación web moderna con Astro, TailwindCSS v4 y Axios
```

---

## Módulos de Lógica de Negocio Implementados

1. **Módulo de Usuarios y Autenticación (`Better Auth`)**:
   - Roles diferenciados: **Estudiante (`student`)** y **Administrador / Personal de Biblioteca (`admin`)**.
   - **Acceso Público**: Exploración completa del catálogo, filtros por categoría y disponibilidad, lectura de sinopsis y reseñas globales con calificación promedio.
   - **Acceso Autenticado**: Solicitud de préstamos, renovaciones en línea, lista de deseos personal, publicación/edición/eliminación de reseñas e historial personal.

2. **Módulo de Catálogo e Inventario de Libros (`Drizzle ORM`)**:
   - Atributos completos: Título, autor, categoría/género, código único ISBN, descripción/sinopsis, portada, stock total y stock disponible.
   - **Stock Dinámico**: Disminuye automáticamente cuando el bibliotecario entrega un libro (`active`) o registra un préstamo manual, y aumenta automáticamente al registrar su devolución (`returned`).
   - **Estado de Disponibilidad**: Calculado dinámicamente como **Disponible** (`availableStock > 0`) o **Agotado** (`availableStock === 0`).

3. **Módulo de Préstamos y Ciclo de Vida del Libro**:
   - Estados: `requested` (Solicitado/Reservado), `active` (Activo/Entregado con fecha límite de 7 o 14 días), `returned` (Devuelto), `overdue` (Atrasado/En Mora).
   - **Límite de Préstamos Simultáneos**: Máximo **3 libros** simultáneos por estudiante.
   - **Unicidad de Préstamo**: Un estudiante no puede tener dos solicitudes o préstamos simultáneos del mismo libro.

4. **Módulo de Renovación de Préstamos**:
   - **Condición de Tiempo**: Solo préstamos en estado `active` cuya fecha límite (`dueDate`) no haya vencido.
   - **Límite de Renovaciones**: Máximo **1 renovación por préstamo**, extendiendo la fecha límite por un periodo idéntico al original (`7` o `14` días).
   - **Sanción Activa**: Rechazo automático si el estudiante posee una sanción activa.

5. **Módulo de Sanciones y Bloqueo de Usuarios**:
   - **Bloqueo Automático por Retraso**: Si un estudiante tiene al menos 1 préstamo en estado `overdue` (fecha actual > fecha límite), su cuenta pasa inmediatamente a estado **Sancionado/Bloqueado** (`isSanctioned = true`).
   - **Restricción por Bloqueo**: Un usuario sancionado no puede solicitar nuevos libros ni renovar préstamos vigentes.
   - **Levantamiento Automático de Sanción**: El bloqueo se retira automáticamente en cuanto el estudiante devuelve todos los libros pendientes fuera de plazo.

6. **Módulo de Lista de Deseos (`Wishlist / Favoritos`)**:
   - Lista personal por estudiante para guardar o remover libros de interés.
   - Indicador en tiempo real que destaca cuando un libro previamente agotado vuelve a tener copias disponibles para solicitarlo de inmediato.

7. **Módulo de Reseñas y Comentarios**:
   - Valoración de **1 a 5 estrellas** y comentario opinativo.
   - Cálculo de promedio global y distribución de calificaciones por libro.
   - **Control de Duplicados**: Una sola reseña por usuario por libro, con opción de editarla o eliminarla en cualquier momento.

8. **Módulo de Administración y Reportes (`Dashboard Admin`)**:
   - **Control Operativo**: Aprobación/entrega física de solicitudes (7 o 14 días), préstamos manuales en mostrador y registro de devoluciones.
   - **Métricas Principales**: Total de préstamos activos, lista detallada de usuarios con libros en atraso y ranking de libros más populares / más prestados.

---

## Requisitos e Instalación (`npm` y `pnpm`)

Tanto el `backend` como el `frontend` están configurados para ejecutarse indistintamente con **`npm`** o **`pnpm`**.

### 1. Base de Datos PostgreSQL
Puedes levantar PostgreSQL con Docker:
```bash
docker compose up -d
```
> **Nota**: El backend incluye soporte automático para PostgreSQL externo mediante `DATABASE_URL` (`pg`) y también respaldo automático con PostgreSQL embebido (`PGlite`) si no hay un servidor PostgreSQL externo corriendo en el puerto 5432, inicializando el esquema y poblando los datos de demostración automáticamente al arrancar.

### 2. Levantar el Backend (`http://localhost:4000`)

Con **npm**:
```bash
cd backend
npm install
npm run dev
```

Con **pnpm**:
```bash
cd backend
pnpm install
pnpm dev
```

Comandos adicionales del backend:
- `npm test` / `pnpm test`: Ejecuta la suite de pruebas de integración de los 8 módulos de negocio.
- `npm run db:seed` / `pnpm db:seed`: Carga datos iniciales (catálogo universitario, usuarios de prueba, préstamos y reseñas).
- `npm run db:push` / `pnpm db:push`: Sincroniza el esquema Drizzle con PostgreSQL.

### 3. Levantar el Frontend (`http://localhost:4321`)

Con **npm**:
```bash
cd frontend
npm install
npm run dev
```

Con **pnpm**:
```bash
cd frontend
pnpm install
pnpm dev
```

---

## Cuentas de Demostración Preconfiguradas

| Rol | Correo Electrónico | Contraseña | Estado Inicial |
| :--- | :--- | :--- | :--- |
| **Administrador / Bibliotecario** | `admin@universidad.edu` | `Admin123!` | Acceso total a inventario, entregas, devoluciones y reportes |
| **Estudiante (Normal)** | `ana.garcia@universidad.edu` | `Estudiante123!` | Cuenta activa con préstamo vigente renovable y lista de deseos |
| **Estudiante (Sancionado / En Mora)** | `carlos.mendez@universidad.edu` | `Estudiante123!` | Bloqueado automáticamente por tener un libro vencido sin devolver |
| **Estudiante 3** | `lucia.torres@universidad.edu` | `Estudiante123!` | Cuenta activa sin sanciones |
