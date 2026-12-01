import { Router } from 'express';
import { z } from 'zod';
import { fromNodeHeaders } from 'better-auth/node';
import { and, eq, inArray, ne } from 'drizzle-orm';
import { db } from '../db/index.js';
import { loans, session, user, wishlists, account } from '../db/schema.js';
import { auth } from '../lib/auth.js';
import { AppError } from '../errors/AppError.js';
import { requireAuth, resolveAuthenticatedUser } from '../middlewares/auth.middleware.js';
import { syncUserSanctions } from '../services/sanction.service.js';
import { toIsoString, type UserDTO } from '../utils/dto.js';

const router = Router();

const registerSchema = z.object({
  name: z
    .string({ message: 'El nombre completo es obligatorio.' })
    .trim()
    .min(2, 'El nombre debe tener al menos 2 caracteres.')
    .max(100, 'El nombre no puede exceder 100 caracteres.'),
  email: z
    .string({ message: 'El correo electrónico es obligatorio.' })
    .trim()
    .email('Ingresa un correo electrónico válido.')
    .transform((v) => v.toLowerCase()),
  password: z
    .string({ message: 'La contraseña es obligatoria.' })
    .min(6, 'La contraseña debe tener al menos 6 caracteres.')
    .max(100, 'La contraseña es demasiado larga.'),
  studentCode: z.string().trim().max(30).optional().nullable(),
});

const loginSchema = z.object({
  email: z
    .string({ message: 'El correo electrónico es obligatorio.' })
    .trim()
    .email('Ingresa un correo electrónico válido.')
    .transform((v) => v.toLowerCase()),
  password: z
    .string({ message: 'La contraseña es obligatoria.' })
    .min(1, 'Debes ingresar tu contraseña.'),
});

const updateProfileSchema = z.object({
  name: z
    .string({ message: 'El nombre completo es obligatorio.' })
    .trim()
    .min(2, 'El nombre debe tener al menos 2 caracteres.')
    .max(100, 'El nombre no puede exceder 100 caracteres.'),
  email: z
    .string({ message: 'El correo electrónico es obligatorio.' })
    .trim()
    .email('Ingresa un correo electrónico válido.')
    .transform((v) => v.toLowerCase()),
  currentPassword: z.string().optional(),
  newPassword: z
    .string()
    .min(6, 'La nueva contraseña debe tener al menos 6 caracteres.')
    .max(100, 'La contraseña es demasiado larga.')
    .optional()
    .or(z.literal('')),
});

async function buildUserDTO(userId: string): Promise<UserDTO> {
  const syncStats = await syncUserSanctions(userId);
  const rows = await db.select().from(user).where(eq(user.id, userId)).limit(1);
  const u = rows[0];
  if (!u) {
    throw AppError.notFound('Usuario no encontrado.');
  }

  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role === 'admin' ? 'admin' : 'student',
    studentCode: u.studentCode ?? null,
    image: u.image ?? null,
    isSanctioned: u.isSanctioned,
    sanctionReason: u.sanctionReason ?? null,
    activeLoansCount: syncStats.activeCount + syncStats.requestedCount + syncStats.overdueCount,
    overdueLoansCount: syncStats.overdueCount,
    createdAt: toIsoString(u.createdAt),
  };
}

// POST /api/users/register
router.post('/register', async (req, res) => {
  const parsed = registerSchema.parse(req.body);

  const existing = await db
    .select({ id: user.id })
    .from(user)
    .where(eq(user.email, parsed.email))
    .limit(1);

  if (existing.length > 0) {
    throw new AppError(
      'CONFLICT',
      'Ya existe una cuenta registrada con este correo electrónico.',
      409,
      [{ field: 'email', message: 'Este correo electrónico ya está en uso.' }]
    );
  }

  let result: { token: string | null; user: { id: string } };
  try {
    result = await auth.api.signUpEmail({
      body: {
        name: parsed.name,
        email: parsed.email,
        password: parsed.password,
      },
    });
  } catch (err) {
    throw AppError.badRequest(
      err instanceof Error ? err.message : 'No se pudo completar el registro de usuario.'
    );
  }

  await db
    .update(user)
    .set({
      role: 'student',
      studentCode: parsed.studentCode ? parsed.studentCode : null,
      isSanctioned: false,
      sanctionReason: null,
    })
    .where(eq(user.id, result.user.id));

  const userDto = await buildUserDTO(result.user.id);

  res.status(201).json({
    success: true,
    message: 'Cuenta registrada exitosamente.',
    data: {
      user: userDto,
      token: result.token || '',
    },
  });
});

// POST /api/users/login
router.post('/login', async (req, res) => {
  const parsed = loginSchema.parse(req.body);

  let result: { token: string; user: { id: string } };
  try {
    result = await auth.api.signInEmail({
      body: {
        email: parsed.email,
        password: parsed.password,
      },
    });
  } catch {
    throw AppError.unauthorized(
      'Credenciales incorrectas. Verifica tu correo electrónico y contraseña.'
    );
  }

  const userDto = await buildUserDTO(result.user.id);

  res.status(200).json({
    success: true,
    message: `Sesión iniciada como ${userDto.name}.`,
    data: {
      user: userDto,
      token: result.token,
    },
  });
});

// POST /api/users/logout
router.post('/logout', async (req, res) => {
  const resolved = await resolveAuthenticatedUser(req);
  if (resolved?.token) {
    await db.delete(session).where(eq(session.token, resolved.token));
  }

  try {
    await auth.api.signOut({
      headers: fromNodeHeaders(req.headers),
    });
  } catch {
    // Ignore if session was Bearer-only
  }

  res.status(200).json({
    success: true,
    message: 'Sesión cerrada correctamente.',
    data: null,
  });
});

// GET /api/users/me
router.get('/me', requireAuth, async (req, res) => {
  const userId = req.authUser!.id;
  const userDto = await buildUserDTO(userId);

  const userWishlists = await db
    .select({ bookId: wishlists.bookId })
    .from(wishlists)
    .where(eq(wishlists.userId, userId));

  const openLoans = await db
    .select({ bookId: loans.bookId })
    .from(loans)
    .where(
      and(
        eq(loans.userId, userId),
        inArray(loans.status, ['requested', 'active', 'overdue'])
      )
    );

  res.status(200).json({
    success: true,
    message: 'Perfil de usuario autenticado recuperado exitosamente.',
    data: {
      user: userDto,
      wishlistBookIds: userWishlists.map((w) => w.bookId),
      activeLoanBookIds: openLoans.map((l) => l.bookId),
    },
  });
});

// PUT & PATCH /api/users/me (Actualizar datos del perfil del estudiante/usuario)
async function handleUpdateProfile(req: Parameters<typeof requireAuth>[0], res: Parameters<typeof requireAuth>[1]) {
  const userId = req.authUser!.id;
  const parsed = updateProfileSchema.parse(req.body);

  const duplicateEmail = await db
    .select({ id: user.id })
    .from(user)
    .where(and(eq(user.email, parsed.email), ne(user.id, userId)))
    .limit(1);

  if (duplicateEmail.length > 0) {
    throw new AppError(
      'CONFLICT',
      'El correo electrónico indicado ya pertenece a otra cuenta.',
      409,
      [{ field: 'email', message: 'Este correo electrónico ya está registrado por otro usuario.' }]
    );
  }

  if (parsed.newPassword && parsed.newPassword.trim().length > 0) {
    if (!parsed.currentPassword || parsed.currentPassword.trim().length === 0) {
      throw new AppError(
        'VALIDATION_ERROR',
        'Debes ingresar tu contraseña actual para establecer una nueva contraseña.',
        400,
        [{ field: 'currentPassword', message: 'Ingresa tu contraseña actual.' }]
      );
    }

    try {
      const currentRows = await db.select().from(user).where(eq(user.id, userId)).limit(1);
      const currentEmail = currentRows[0]?.email || parsed.email;

      // Verificar contraseña actual mediante Better Auth
      await auth.api.signInEmail({
        body: {
          email: currentEmail,
          password: parsed.currentPassword,
        },
      });

      const ctx = await auth.$context;
      const hashedPassword = await ctx.password.hash(parsed.newPassword);
      await db
        .update(account)
        .set({
          password: hashedPassword,
          updatedAt: new Date(),
        })
        .where(eq(account.userId, userId));
    } catch {
      throw new AppError(
        'VALIDATION_ERROR',
        'La contraseña actual es incorrecta o no se pudo actualizar la clave.',
        400,
        [{ field: 'currentPassword', message: 'Contraseña actual incorrecta.' }]
      );
    }
  }

  await db
    .update(user)
    .set({
      name: parsed.name,
      email: parsed.email,
      updatedAt: new Date(),
    })
    .where(eq(user.id, userId));

  const userDto = await buildUserDTO(userId);

  const userWishlists = await db
    .select({ bookId: wishlists.bookId })
    .from(wishlists)
    .where(eq(wishlists.userId, userId));

  const openLoans = await db
    .select({ bookId: loans.bookId })
    .from(loans)
    .where(
      and(
        eq(loans.userId, userId),
        inArray(loans.status, ['requested', 'active', 'overdue'])
      )
    );

  res.status(200).json({
    success: true,
    message: 'Datos de perfil actualizados correctamente.',
    data: {
      user: userDto,
      wishlistBookIds: userWishlists.map((w) => w.bookId),
      activeLoanBookIds: openLoans.map((l) => l.bookId),
    },
  });
}

router.put('/me', requireAuth, handleUpdateProfile);
router.patch('/me', requireAuth, handleUpdateProfile);

export default router;
