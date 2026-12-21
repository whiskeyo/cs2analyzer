# syntax=docker/dockerfile:1

FROM rust:1.87-bookworm AS builder
WORKDIR /src

COPY Cargo.toml Cargo.lock ./
COPY crates ./crates
COPY apps/server ./apps/server

RUN cargo build --release -p cs2analyzer-server --locked

FROM debian:bookworm-slim AS runtime
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates wget \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --system --create-home --uid 10001 --shell /usr/sbin/nologin cs2analyzer

COPY --from=builder /src/target/release/cs2analyzer-server /usr/local/bin/cs2analyzer-server

USER cs2analyzer
EXPOSE 8080
ENV BIND_ADDR=0.0.0.0:8080
HEALTHCHECK --interval=10s --timeout=3s --retries=5 \
    CMD wget -qO- http://127.0.0.1:8080/healthz >/dev/null || exit 1

ENTRYPOINT ["/usr/local/bin/cs2analyzer-server"]
