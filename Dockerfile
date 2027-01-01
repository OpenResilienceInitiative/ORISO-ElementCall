FROM --platform=$BUILDPLATFORM alpine:3.25.1@sha256:deacde40308b959536d03736c06b3d40e090189155a25fe244ec5c606cf9dc2e AS builder

COPY ./dist /dist

# Compress assets to work with nginx-gzip-static-module
WORKDIR /dist/assets
RUN gzip -k ../index.html *.js *.map *.css *.wasm *-app-*.json

# Only compressed static files cross the stage boundary. The Debian nginx
# runtime avoids the Alpine ARM64 BusyBox patch lag on both release paths.
FROM nginxinc/nginx-unprivileged:1.31.7-trixie@sha256:09b0d3eda2aa592d2487f284519419015cab010d7df16cd0fe224b585fc60eb6
USER root
RUN apt-get -o APT::Update::Error-Mode=any update \
    && DEBIAN_FRONTEND=noninteractive apt-get -y --no-install-recommends upgrade \
    && rm -rf /var/lib/apt/lists/*
USER 101

COPY --from=builder /dist /app
COPY config/nginx.conf /etc/nginx/conf.d/default.conf
RUN nginx -t && test -r /app/index.html && test -s /app/index.html.gz

EXPOSE 8080
