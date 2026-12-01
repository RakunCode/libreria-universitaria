# ============================================================================
# Etapa 1: Build de Astro con Node 22 Alpine
# ============================================================================
FROM node:22-alpine AS builder

WORKDIR /app

COPY package.json ./
RUN npm install --no-audit --no-fund

COPY tsconfig.json astro.config.mjs .postcssrc.json ./
COPY public ./public
COPY src ./src

# URL de la API para el cliente Axios (por defecto '/api' a través del proxy Nginx interno)
ARG PUBLIC_API_URL=/api
ENV PUBLIC_API_URL=${PUBLIC_API_URL}

RUN npm run build

# ============================================================================
# Etapa 2: Servidor web ultraligero con Nginx Alpine (~15MB)
# ============================================================================
FROM nginx:1.27-alpine AS runner

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/dist /usr/share/nginx/html

EXPOSE 4321

CMD ["nginx", "-g", "daemon off;"]
