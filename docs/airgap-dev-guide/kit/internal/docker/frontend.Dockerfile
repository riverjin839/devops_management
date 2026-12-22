ARG DEPS_IMAGE
ARG BASE_IMAGE
FROM ${DEPS_IMAGE} AS builder
COPY . .
RUN npm run build

FROM ${BASE_IMAGE}
RUN rm -rf /usr/share/nginx/html/*
COPY --from=builder /app/dist /usr/share/nginx/html
