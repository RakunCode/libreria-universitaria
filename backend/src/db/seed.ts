import { pathToFileURL } from 'node:url';
import { syncAllSanctions } from '../services/sanction.service.js';

/**
 * Inicialización limpia sin datos mockeados.
 * Los usuarios se registran desde la plataforma y el rol de administrador
 * se asigna mediante SQL sobre un usuario registrado:
 * UPDATE "user" SET role = 'admin' WHERE id = (SELECT id FROM "user" ORDER BY RANDOM() LIMIT 1);
 */
export async function seedDatabase(): Promise<void> {
  await syncAllSanctions();
}

const isDirectRun =
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectRun) {
  const { initializeDatabase } = await import('./init.js');
  await initializeDatabase({ seedIfEmpty: false });
  console.log('Esquema de base de datos verificado sin datos mockeados.');
  process.exit(0);
}
