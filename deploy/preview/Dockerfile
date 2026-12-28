# The site and the API of one pull request, on port 8080. Everything is built before this:
# artifact/whorlytail-server by the build-server-arm64 action, web/dist by npm run build:preview.
#   docker build --file deploy/preview/Dockerfile --tag IMAGE .
# The release has to be the one the server is built on, for its glibc.
FROM ubuntu:26.04@sha256:a8417def3fc37c2d8cf513fe69ef871d415a45a27847779fae461c5047710edd

RUN apt-get update \
  && DEBIAN_FRONTEND=noninteractive apt-get install --yes --no-install-recommends libgmp10 nginx zlib1g \
  && rm -rf /var/lib/apt/lists/* \
  && useradd --uid 10001 --no-create-home --shell /usr/sbin/nologin whorlytail \
  && install --directory --owner=whorlytail --group=whorlytail --mode=0700 /data

COPY --chmod=0755 artifact/whorlytail-server /usr/local/bin/whorlytail-server
COPY --chmod=0755 deploy/preview/whorlytail-preview.sh /usr/local/bin/whorlytail-preview
COPY deploy/preview/config.yaml deploy/preview/nginx.conf /etc/whorlytail/
COPY web/dist /srv/web

ENV LANG=C.UTF-8
USER whorlytail
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --start-interval=1s CMD ["whorlytail-preview", "healthcheck"]
ENTRYPOINT ["whorlytail-preview"]
CMD ["serve"]
