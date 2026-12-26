# Membangun srtla_rec dari fork OpenIRL.
# Ini opsional dan hanya untuk encoder SRTLA/bonding; relay utama tetap MediaMTX.
FROM debian:bookworm-slim AS build

ARG SRTLA_REPO=https://github.com/OpenIRL/srtla.git
ARG SRTLA_REF=main

RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      ca-certificates git cmake g++ make libspdlog-dev \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /src
RUN git clone --depth 1 --branch "${SRTLA_REF}" "${SRTLA_REPO}" srtla \
 && cmake -S srtla -B srtla/build -DCMAKE_BUILD_TYPE=Release \
 && cmake --build srtla/build --parallel \
 && find srtla/build -maxdepth 2 -type f -name srtla_rec -exec cp {} /usr/local/bin/srtla_rec \; \
 && test -x /usr/local/bin/srtla_rec

FROM debian:bookworm-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends libspdlog-dev \
 && rm -rf /var/lib/apt/lists/* \
 && useradd --system --no-create-home --shell /usr/sbin/nologin srtla

COPY --from=build /usr/local/bin/srtla_rec /usr/local/bin/srtla_rec
USER srtla

# UDP 5000 = SRTLA masuk. Tujuan SRT biasa default MediaMTX 127.0.0.1:8890.
EXPOSE 5000/udp
ENTRYPOINT ["/usr/local/bin/srtla_rec"]
CMD ["--srtla_port", "5000", "--srt_hostname", "127.0.0.1", "--srt_port", "8890"]
