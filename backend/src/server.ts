import 'dotenv/config';
import { app } from './app.js';
import { initializeDatabase } from './db/init.js';

const PORT = Number(process.env.PORT || 4000);

async function bootstrap() {
  try {
    await initializeDatabase({ seedIfEmpty: true });
    app.listen(PORT, () => {
      console.log(`================================================================`);
      console.log(`📚 Biblioteca Universitaria API corriendo en http://localhost:${PORT}`);
      console.log(`🔐 Better Auth Endpoint: http://localhost:${PORT}/api/auth`);
      console.log(`🩺 Healthcheck:          http://localhost:${PORT}/api/health`);
      console.log(`================================================================`);
    });
  } catch (err) {
    console.error('❌ Error fatal al iniciar el servidor:', err);
    process.exit(1);
  }
}

bootstrap();
