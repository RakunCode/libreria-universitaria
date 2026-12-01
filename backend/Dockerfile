FROM node:22-alpine

WORKDIR /app

# Copiar manifiestos de dependencias
COPY package.json ./

# Instalar dependencias necesarias
RUN npm install --no-audit --no-fund

# Copiar código fuente y configuración TypeScript/Drizzle
COPY tsconfig.json drizzle.config.ts ./
COPY src ./src

ENV NODE_ENV=production
ENV PORT=4000
ENV USE_PGLITE=false

EXPOSE 4000

CMD ["node", "--import", "tsx", "src/server.ts"]
