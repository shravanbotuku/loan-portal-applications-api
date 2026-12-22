# Multi-stage. The service has no npm dependencies, so the build stage only checks the
# code parses and gathers what the final image needs. Both stages are pinned by digest
# (index digests: linux/amd64 and linux/arm64 resolve from the same line).
# Node 26 (LTS, "Lithium") on a distroless Debian 13 base. Update digests with Dependabot.
# The build stage runs on the builder's own CPU (BUILDPLATFORM). Its only RUN is a syntax check that
# writes nothing, and the files it copies are text, so the same output goes into the amd64 and the
# arm64 image and no arm64 emulation is needed.
FROM --platform=$BUILDPLATFORM gcr.io/distroless/nodejs26-debian13@sha256:1999add58ac3e8267655ac284abb7a518edd4bc39c2d41fa77beb50844421661 AS build
WORKDIR /app
COPY package.json ./
COPY src ./src
# distroless has no shell; node itself is the entrypoint, so check syntax with it.
RUN ["/nodejs/bin/node", "--check", "src/server.js"]

FROM gcr.io/distroless/nodejs26-debian13@sha256:1999add58ac3e8267655ac284abb7a518edd4bc39c2d41fa77beb50844421661
WORKDIR /app
COPY --from=build --chown=10001:10001 /app /app
# Numeric non-root user: Kubernetes can verify it without reading /etc/passwd.
USER 10001:10001
ENV NODE_ENV=production PORT=8080
EXPOSE 8080
# Writes nothing to disk, so a read-only root filesystem works (/tmp is available if needed).
CMD ["src/server.js"]
