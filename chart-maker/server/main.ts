/**
 * 실행: PROM_URL=http://prometheus:9090 npm run server
 *   PORT                  (기본 8080)
 *   PROM_URL              Prometheus / Thanos Query 주소 (필수)
 *   PROM_TOKEN            Prometheus 앞 프록시가 토큰을 요구할 때
 *   ARGOCD_NAMESPACE      Argo CD Application 이 있는 네임스페이스 (기본 argocd)
 *   REQUIRE_USER_TOKEN    false 면 서버 자신의 서비스어카운트로 조회 (개발용)
 *   DOCS_GIT_DIR          문서 저장소 체크아웃 경로 (아크·문서 덴드로그램)
 *   DOCS_GIT_URL_BASE     문서 웹 주소 접두어 (예: https://git.example.com/ops/docs/blob/main/)
 *   CONFLUENCE_URL        https://<site>.atlassian.net
 *   CONFLUENCE_AUTH       Authorization 헤더 값 (예: "Basic <base64(email:apiToken)>")
 *   CONFLUENCE_SPACES     허용 space key, 쉼표 구분
 *   SPEC_STORE_DIR        저장된 차트(스펙·버전) 디렉터리. 없으면 메모리 (재시작 시 사라짐)
 *   USER_HEADER           게이트웨이가 넣는 사용자 이름 헤더 (기본 x-forwarded-user)
 *   EDITOR_DIR            편집 화면 빌드 결과(dist/editor)를 같은 서버에서 제공할 때
 */
import express from 'express';
import { createApp } from './app';
import { FileSpecStore, MemorySpecStore } from './specStore';
import { PrometheusClient } from './connectors/prometheus';
import { KubernetesClient, kubeConfigFor } from './connectors/kubernetes';
import { ConfluenceSource, GitMarkdownSource, type DocumentSource } from './connectors/documents';

const promUrl = process.env.PROM_URL;
if (!promUrl) {
  console.error('PROM_URL 환경 변수가 필요합니다');
  process.exit(1);
}
const metrics = new PrometheusClient({ url: promUrl, token: process.env.PROM_TOKEN });
const requireUserToken = process.env.REQUIRE_USER_TOKEN !== 'false';

const docs: Partial<Record<'git' | 'confluence', DocumentSource>> = {}; // pep 원천은 PEP 화면에서만
if (process.env.DOCS_GIT_DIR) docs.git = new GitMarkdownSource({ root: process.env.DOCS_GIT_DIR, urlBase: process.env.DOCS_GIT_URL_BASE });
if (process.env.CONFLUENCE_URL && process.env.CONFLUENCE_AUTH) {
  docs.confluence = new ConfluenceSource({
    baseUrl: process.env.CONFLUENCE_URL,
    authorization: process.env.CONFLUENCE_AUTH,
    allowedSpaces: (process.env.CONFLUENCE_SPACES ?? '').split(',').map((s) => s.trim()).filter(Boolean),
  });
}

const storeDir = process.env.SPEC_STORE_DIR;
if (!storeDir) console.warn('SPEC_STORE_DIR 가 없어 저장된 차트를 메모리에 둡니다 (재시작 시 사라짐)');

const app = createApp({
  requireUserToken,
  store: storeDir ? new FileSpecStore(storeDir) : new MemorySpecStore(),
  storeKind: storeDir ? 'file' : 'memory',
  userHeader: process.env.USER_HEADER,
  docSources: Object.keys(docs) as ('git' | 'confluence')[],
  ctxFor: (token) => ({
    metrics,
    docs,
    cluster: new KubernetesClient(kubeConfigFor(token), { argoNamespace: process.env.ARGOCD_NAMESPACE }),
  }),
});

if (process.env.EDITOR_DIR) app.use(express.static(process.env.EDITOR_DIR));

const port = Number(process.env.PORT ?? 8080);
app.listen(port, () => console.log(`chart-maker api :${port} (user token ${requireUserToken ? '필수' : '선택'})`));
