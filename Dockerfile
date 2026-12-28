# Hugging Face Spaces / Render Docker image for Lyceum (hosted demo mode).
# Defaults to port 7860 (Hugging Face Spaces standard); override PORT on Render.
FROM oven/bun:1.3.14-slim AS base

WORKDIR /app

# Install workspace dependencies first for better layer caching.
COPY package.json bun.lock tsconfig.json ./
COPY apps/sarvam-web/package.json apps/sarvam-web/
COPY packages/agents/package.json packages/agents/
COPY packages/cli/package.json packages/cli/
COPY packages/core/package.json packages/core/
COPY packages/llms/package.json packages/llms/
COPY packages/sdk/package.json packages/sdk/
COPY packages/shared/package.json packages/shared/
COPY packages/voice/package.json packages/voice/
COPY packages/web/package.json packages/web/
COPY packages/web-app/package.json packages/web-app/
RUN bun install --frozen-lockfile

# Copy source and build the CLI + bundled web-app UI.
COPY packages ./packages
COPY assets ./assets
COPY demo-course ./demo-course
RUN bun run build

# Hugging Face Spaces runs containers as non-root UID 1000.
RUN mkdir -p /home/bun/.lyceum/hosted && chown -R 1000:1000 /home/bun/.lyceum
USER 1000

ENV NODE_ENV=production \
    LYCEUM_HOSTED=1 \
    LYCEUM_HOST=0.0.0.0 \
    PORT=7860 \
    LYCEUM_LIMIT_STT=8 \
    LYCEUM_LIMIT_CHAT=12 \
    LYCEUM_LIMIT_SPEAK=12 \
    LYCEUM_GLOBAL_LIMIT_STT=100 \
    LYCEUM_GLOBAL_LIMIT_CHAT=150 \
    LYCEUM_GLOBAL_LIMIT_SPEAK=150 \
    LYCEUM_TTS_MAX_CHARS=500 \
    HOME=/home/bun

EXPOSE 7860

WORKDIR /app/demo-course
CMD ["sh", "-c", "exec bun /app/packages/cli/dist/bin.js web --port ${PORT:-7860}"]
