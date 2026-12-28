# K8S 구축 보고기 — 정적(musl) 실행 파일 하나. 설치 Job 의 초기 컨테이너가 이 파일을 Kubespray 컨테이너에 넣는다.
# 빌드:  docker build -t pep-build-reporter build-reporter-rs
FROM rust:1.97-alpine AS build
RUN apk add --no-cache musl-dev
WORKDIR /src
# 의존성 레이어 캐시 — 소스 없이 먼저 의존 crate 만 빌드한다.
COPY Cargo.toml Cargo.lock ./
RUN mkdir src && echo 'fn main(){}' > src/main.rs && cargo build --release --locked && rm -rf src
COPY src ./src
RUN touch src/main.rs && cargo build --release --locked

FROM gcr.io/distroless/static-debian12
COPY --from=build /src/target/release/pep-build-reporter /pep-build-reporter
ENTRYPOINT ["/pep-build-reporter"]
