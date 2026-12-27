# CI tests with this Go version too: it reads it from here.
FROM golang:1.27.5-alpine3.25 AS build
WORKDIR /src
COPY go.mod ./
COPY cmd ./cmd
COPY internal ./internal
COPY web ./web
ARG VERSION=
# The release goes into the page and its stylesheet's address, so a Home Screen app that kept an
# old page sees that a new release is out and reloads (core.js), and can't reuse old styles.
RUN if [ -n "$VERSION" ]; then sed -i "s/name=\"vesta-build\" content=\"\"/name=\"vesta-build\" content=\"$VERSION\"/; s/href=\"app.css\"/href=\"app.css?v=$VERSION\"/; s/href=\"notes.css\"/href=\"notes.css?v=$VERSION\"/; s/href=\"atlas.css\"/href=\"atlas.css?v=$VERSION\"/" web/app/index.html && grep -q "app.css?v=$VERSION" web/app/index.html && grep -q "notes.css?v=$VERSION" web/app/index.html; fi
RUN CGO_ENABLED=0 go build -trimpath -buildvcs=false -ldflags="-s -w -X main.version=$VERSION" -o /out/vesta ./cmd/vesta && mkdir /out/data /out/backups

# Only the program and the certificate list it needs to reach push services. No shell.
FROM scratch
COPY --from=build /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/
COPY --from=build /out/vesta /vesta
COPY LICENSE /LICENSE
COPY --from=build --chown=1000:1000 /out/data /data
COPY --from=build --chown=1000:1000 /out/backups /backups
ENV DATA_DIR=/data PORT=8080
# Volumes mounted on /data and /backups must be writable by uid 1000.
USER 1000:1000
EXPOSE 8080
ENTRYPOINT ["/vesta"]
