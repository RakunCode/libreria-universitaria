// @ts-check
import { defineConfig } from 'astro/config';
import tailwindcssPostcss from '@tailwindcss/postcss';

export default defineConfig({
  server: {
    port: 4321,
    host: true,
  },
  vite: {
    css: {
      postcss: {
        plugins: [tailwindcssPostcss()],
      },
    },
  },
});
