# syntax=docker/dockerfile:1
# Utopia Film Registry: Next.js behind server.mjs, with c2pa-rs in WebAssembly.
#
# credo-cawg is a private package on GitHub Packages: NODE_AUTH_TOKEN is a GitHub token with read:packages.
#   docker build --secret id=NODE_AUTH_TOKEN,env=NODE_AUTH_TOKEN -t film-registry .

# The signer: the crate in signer/ against the c2pa-rs commit in signer/C2PA_RS_REV
FROM rust:1.100-trixie AS signer
# wasm-bindgen-cli: the version of wasm-bindgen in signer/Cargo.lock, or wasm-pack fetches its own.
# BINARYEN_CORES: with many threads, wasm-opt takes minutes in a container.
ENV BINARYEN_CORES=1
RUN rustup target add wasm32-unknown-unknown \
  && cargo install wasm-pack --version 0.14.0 --locked \
  && cargo install wasm-bindgen-cli --version 0.2.130 --locked
WORKDIR /src
COPY signer/C2PA_RS_REV ./
RUN git init -q c2pa-rs && cd c2pa-rs \
  && git fetch -q --depth 1 https://github.com/mrappard/c2pa-rs-text-support "$(cat ../C2PA_RS_REV)" \
  && git checkout -q FETCH_HEAD && rm -f rust-toolchain.toml rust-toolchain
COPY signer/Cargo.toml signer/Cargo.lock ./registry/signer/
COPY signer/src ./registry/signer/src
RUN wasm-pack build registry/signer --release --target nodejs --out-dir pkg --no-pack -- --locked

FROM node:22-bookworm-slim AS build
ENV NEXT_TELEMETRY_DISABLED=1
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN --mount=type=secret,id=NODE_AUTH_TOKEN,env=NODE_AUTH_TOKEN npm ci
COPY . .
RUN npx next build && npm prune --omit=dev

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production PORT=8080 HOSTNAME=0.0.0.0 DATA_DIR=/tmp/data NEXT_TELEMETRY_DISABLED=1
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/.next ./.next
COPY --from=build /app/package.json /app/next.config.ts /app/server.mjs ./
COPY --from=build /app/vocab ./vocab
COPY --from=build /app/config ./config
COPY signer/package.json signer/worker.mjs ./signer/
COPY --from=signer /src/registry/signer/pkg ./signer/pkg
USER node
EXPOSE 8080
CMD ["node", "server.mjs"]
