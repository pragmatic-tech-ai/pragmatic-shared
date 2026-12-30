# Helm 3 alone, for an app that installs charts but drives no clusters (the hive agent, C3.4): no kubectl/kind/docker CLI.
# The download is checked against a pinned sha256 for the build's TARGETARCH. Upstream checksums:
# get.helm.sh/helm-<v>-linux-<arch>.tar.gz.sha256sum. The stage is named provisioning-tools so the shared helm COPY applies.
FROM node:22-slim@sha256:e9f565d32859f0cbfb52125eafe8be39390f24dac302dc3cdf566e8ba3ab21ee AS provisioning-tools
ARG TARGETARCH
{{HelmArgs}}
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl && rm -rf /var/lib/apt/lists/*
RUN set -eu; \
    case "$TARGETARCH" in amd64|arm64) ;; *) echo "unsupported TARGETARCH $TARGETARCH" >&2; exit 1 ;; esac; \
    mkdir -p /tools && cd /tools; \
{{HelmFetch}}
    chmod 0755 helm
