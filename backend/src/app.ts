import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { toNodeHandler } from 'better-auth/node';
import { auth } from './lib/auth.js';
import usersRouter from './routes/users.routes.js';
import booksRouter from './routes/books.routes.js';
import loansRouter from './routes/loans.routes.js';
import wishlistRouter from './routes/wishlist.routes.js';
import reviewsRouter from './routes/reviews.routes.js';
import adminRouter from './routes/admin.routes.js';
import { errorHandler, notFoundHandler } from './middlewares/errorHandler.js';

export function createApp() {
  const app = express();

  app.use(
    helmet({
      crossOriginResourcePolicy: false,
      contentSecurityPolicy: false,
    })
  );

  app.use(
    cors({
      origin: (origin, callback) => {
        callback(null, origin || true);
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'Cookie'],
    })
  );

  // Mount Better Auth handler before express.json() as recommended by Better Auth docs
  app.all('/api/auth/*splat', toNodeHandler(auth));

  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true }));

  app.get('/api/health', (_req, res) => {
    res.status(200).json({
      success: true,
      message: 'API de Sistema de Gestión de Biblioteca Universitaria en línea.',
      data: {
        status: 'ok',
        service: 'libreria-universitaria-backend',
        timestamp: new Date().toISOString(),
      },
    });
  });

  // Mount Domain Routers
  app.use('/api/users', usersRouter);
  app.use('/api/books', booksRouter);
  app.use('/api/loans', loansRouter);
  app.use('/api/wishlist', wishlistRouter);
  app.use('/api/reviews', reviewsRouter);
  app.use('/api/admin', adminRouter);

  // 404 & Global Exception Handler
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

export const app = createApp();
