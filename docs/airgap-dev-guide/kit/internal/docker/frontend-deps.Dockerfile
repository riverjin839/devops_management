# export-release.sh 가 외부망 PC 에서 빌드해 반입한다. 공개 npm 패키지만 들어가며 사내 코드는 없다.
FROM node:20-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
