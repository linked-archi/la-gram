# The room server's container image: the npm package, installed globally. README.md says how to run it.
#
# It is built from the file that `npm pack` makes, so it holds exactly what npm publishes. From la-gram's folder:
#
#   npm run build:rooms-server && (cd packages/rooms-server && npm pack)
#   docker build --tag rooms-server packages/rooms-server
#   npm run build:rooms-client && node scripts/check-rooms-packages.mjs --image rooms-server
#
# There is no ENTRYPOINT of its own, so a command is run by its name:
# `docker run … rooms-server compact <id>`.
ARG NODE_IMAGE=node:22-bookworm-slim
FROM ${NODE_IMAGE}

ARG VERSION=0.0.0
LABEL org.opencontainers.image.title="rooms-server" \
      org.opencontainers.image.description="The server that holds the rooms in which several people edit one la-gram architecture model at the same time" \
      org.opencontainers.image.source="https://github.com/linked-archi/la-gram" \
      org.opencontainers.image.documentation="https://github.com/linked-archi/la-gram/tree/main/packages/rooms-server" \
      org.opencontainers.image.licenses="Apache-2.0" \
      org.opencontainers.image.version="${VERSION}"

# /data belongs to the user that the server runs as. Docker gives a new volume the owner of the folder that it is
# mounted at, so the server can write into one.
COPY linked.archi-rooms-server-*.tgz /tmp/
RUN npm install --global --no-audit --no-fund /tmp/linked.archi-rooms-server-*.tgz \
 && rm /tmp/linked.archi-rooms-server-*.tgz \
 && npm cache clean --force \
 && install --directory --owner=node --group=node --mode=0700 /data /data/rooms

# HOST: inside a container, 127.0.0.1 is the container alone, and a published port would not reach the server. Who
# reaches the server is decided by how the container's port is published.
ENV NODE_ENV=production HOST=0.0.0.0 PORT=1234 DATA_DIR=/data/rooms
USER node
EXPOSE 1234

# At /data, not at /data/rooms: Docker would put a volume of its own at /data/rooms, also when somebody mounts theirs at
# /data. Theirs would then stay empty, and the rooms would go with the container.
VOLUME /data

# GET / answers without reading a room.
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.PORT || 1234}/`, { signal: AbortSignal.timeout(4000) }).then((answer) => process.exit(answer.ok ? 0 : 1), () => process.exit(1))"]

CMD ["rooms-server"]
