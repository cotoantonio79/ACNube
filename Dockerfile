# syntax=docker/dockerfile:1

# 1. Interfaz SolidJS compilada con Bun.
FROM oven/bun:1.4 AS frontend-builder
WORKDIR /build/frontend
COPY frontend/package.json frontend/bun.lock ./
RUN bun install --frozen-lockfile
COPY frontend/ ./
RUN bun run build

# 2. Backend Rust compilado en release.
FROM rust:1.100-bookworm AS backend-builder
WORKDIR /build/backend
COPY backend/Cargo.toml backend/Cargo.lock ./
# Compila primero las dependencias con un main vacío para aprovechar la caché.
RUN mkdir -p src && printf 'fn main() {}\n' > src/main.rs && cargo build --release --locked
COPY backend/ ./
RUN touch src/main.rs src/lib.rs && cargo build --release --locked

# 3. Imagen final mínima, sin toolchains ni código fuente.
FROM debian:bookworm-slim AS runtime

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --system --uid 10001 --create-home --home-dir /home/acnube acnube \
    && mkdir -p /data/storage /app/frontend/dist \
    && chown -R acnube:acnube /data /app

COPY --from=backend-builder /build/backend/target/release/acnube-backend /usr/local/bin/acnube-backend
COPY --from=frontend-builder --chown=acnube:acnube /build/frontend/dist/ /app/frontend/dist/

USER acnube

ENV BIND_ADDR=0.0.0.0:8080 \
    STORAGE_DIR=/data/storage \
    STATIC_DIR=/app/frontend/dist

EXPOSE 8080
ENTRYPOINT ["acnube-backend"]

