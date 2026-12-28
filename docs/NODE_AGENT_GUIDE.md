# 노드 에이전트 설치 가이드

대상 클러스터의 노드마다 1개씩 떠서 노드 메트릭·커널 파라미터·containerd/kubelet 설정·NIC 상태를 PEP 로 보내는
DaemonSet(`node-param-agent`)의 설치와 문제 해결. 권한·읽는 경로는 [`deploy/k8s/node-param-agent/README.md`](../deploy/k8s/node-param-agent/README.md).

## 구성

```
PEP 클러스터                                     대상 클러스터 (여러 개)
backend  ◀── POST /api/v1/node-params/agent/report ──  DaemonSet node-param-agent
  └ 앱 Secret                                            └ Secret node-param-agent-config
     NODE_PARAM_INGEST_TOKEN  ◀──── 같은 값 ────▶           NODE_PARAM_INGEST_TOKEN · PEP_API_URL · PEP_CLUSTER
```

- `NODE_PARAM_INGEST_TOKEN` 은 발급받는 값이 아니라 **직접 만드는 무작위 문자열**이다.
- backend 에 하나만 있으므로 **모든 클러스터의 에이전트가 같은 값**을 쓴다.
- 토큰이므로 ConfigMap 이 아니라 **앱 Secret** 에 둔다. 없어도 backend 는 기동하고, 에이전트 보고만 503 으로 거부한다.

## 1. 설치 방식별 이름

아래 명령은 `deploy-airgap.sh` 설치 기준이다. 다른 방식이면 이름을 바꾼다.

| 설치 방식 | 네임스페이스 | 앱 Secret | Deployment | 토큰 |
|---|---|---|---|---|
| `deploy-airgap.sh` | `k8s-monitor` | `k8s-monitor-secret` | `backend` | `deploy`·`all` 이 없을 때 자동 생성 |
| Kustomize prod | `k8s-monitor-prod` | `k8s-monitor-secret` | `prod-backend` | 직접 넣는다 |
| Helm prod·airgap | `k8s-monitor` | `k8s-monitor-app-secret` | `backend` | 직접 넣는다 |
| Helm 기본(차트가 Secret 생성) | `k8s-monitor` | `k8s-monitor-secret` | `backend` | values `secrets.nodeParamIngestToken` |

## 2. backend 토큰 확인·등록

이미 있는지 본다. 값이 나오면 그대로 3으로 간다(바꾸면 기존 에이전트가 모두 401 이 된다).

```bash
kubectl -n k8s-monitor get secret k8s-monitor-secret -o jsonpath='{.data.NODE_PARAM_INGEST_TOKEN}' | base64 -d
```

비어 있으면 만들어 넣고 backend 를 재시작한다. Secret 만 바꾸면 떠 있는 파드에는 반영되지 않는다.

```bash
TOKEN=$(openssl rand -hex 32)
kubectl -n k8s-monitor patch secret k8s-monitor-secret --type merge -p "{\"stringData\":{\"NODE_PARAM_INGEST_TOKEN\":\"$TOKEN\"}}"
kubectl -n k8s-monitor rollout restart deployment/backend
kubectl -n k8s-monitor rollout status deployment/backend
```

파드가 읽었는지 확인한다(값은 출력하지 않는다).

```bash
kubectl -n k8s-monitor exec deploy/backend -c backend -- sh -c '[ -n "$NODE_PARAM_INGEST_TOKEN" ] && echo 있음 || echo 없음'
```

**없음**이면 Deployment 가 이 키를 읽지 않는 예전 매니페스트다(2.19.0 까지의 Kustomize). 새 매니페스트로 배포하거나 직접 연결한다.

```bash
kubectl -n k8s-monitor set env deployment/backend --from=secret/k8s-monitor-secret --keys=NODE_PARAM_INGEST_TOKEN
```

## 3. 에이전트 설치

1. PEP ▸ K8S 허브 ▸ 메트릭 ▸ **설정** ▸ 에이전트 매니페스트를 연다. 클러스터 UUID 와 PEP 주소는 채워져 있다.
   늘 같은 이미지·네임스페이스·PEP 주소를 쓰면 왼쪽 「에이전트 기본값」에 저장해 둔다.
2. 화면에서 아래를 고친 뒤 **복사** 또는 **받기**. 고친 내용은 PEP 에 저장되지 않는다.

   | 항목 | 값 |
   |---|---|
   | `NODE_PARAM_INGEST_TOKEN` | 2 에서 확인한 값 (`REPLACE-WITH-NODE_PARAM_INGEST_TOKEN` 자리) |
   | `PEP_API_URL` | **노드에서 닿는** PEP 주소 + `/api/v1`. 화면을 연 주소가 들어 있으므로 `localhost` 나 포트포워드 주소면 바꾼다 |
   | `PEP_TLS_VERIFY` | 사설 인증서면 `"false"` |
   | `image` | PEP 와 같은 버전 태그가 들어 있다. `latest` 는 이미 받아 둔 노드가 새로 받지 않으니 쓰지 않는다. 폐쇄망이면 `<레지스트리>/k8s-monitor/node-agent:<태그>` (반입: [`DEPLOY_GUIDE.md`](DEPLOY_GUIDE.md) 방법 C). 메트릭은 2.2.0, 파드·etcd 는 2.3.0 이상이 보낸다 |

3. **대상 클러스터**에 적용한다.

   ```bash
   kubectl apply -f pep-node-agent-<클러스터>.yaml
   kubectl -n k8s-monitor-agent rollout status ds/node-param-agent
   ```

GitOps 로 관리하면 화면 대신 `deploy/k8s/node-param-agent/` 의 템플릿을 쓴다. 이미지가 `latest` 이므로 릴리스 버전 태그로 바꾼다.

## 4. 확인

```bash
kubectl -n k8s-monitor-agent logs ds/node-param-agent --tail=20
```

`보고 완료 …` 가 주기마다 한 줄씩 찍히고, 메트릭 ▸ **현황**에 노드가 보이면 끝이다.

## 파드·etcd 메트릭

에이전트 2.3.0 이상이 읽는다. 2.2.x 에서 올릴 때는 이미지만 바꾸지 말고 **매니페스트를 다시 받아 적용**한다 — 파드 조회 권한(ServiceAccount·ClusterRole)이 새로 들어간다. 토큰 자리는 다시 채운다.

- **파드**: 파드 목록은 API 서버, 사용량은 그 노드의 kubelet(`KUBELET_URL`, 기본 `https://127.0.0.1:10250`)에서 읽는다. kubelet `address` 를 노드 IP 로만 열어 두었으면 이 값을 바꾼다.
- **etcd**: kubeadm 은 `--listen-metrics-urls=http://127.0.0.1:2381` 로 열어 두므로 그대로 읽힌다. 다른 방식으로 설치했으면 이 옵션을 켜거나, 메트릭 ▸ **명령** ▸ etcd 에서 주소를 바꾼다.
  클라이언트 인증서가 필요한 `https://…:2379/metrics` 는 읽지 않는다.

## 1.x Python 에이전트에서 바꾸기

backend 이미지로 띄우던 1.x 에이전트는 없어졌다(D-326). 이미 떠 있는 것은 옛 backend 이미지로 계속 보고하지만, 그 DaemonSet 의 이미지를 새 backend 로 올리면 기동하지 못한다.
이미지 태그가 `latest` 면 새로 추가한 노드가 새 backend 를 받아 그 노드에서만 기동하지 못한다.
DaemonSet 이름이 같으므로 3 의 매니페스트를 적용하면 바뀐다.

1. 남은 곳을 찾는다 — 대상 클러스터에서 이미지 이름에 `backend` 가 있으면 1.x 다.

   ```bash
   kubectl -n k8s-monitor-agent get ds -o wide
   ```

2. 폐쇄망이면 `node-agent` 이미지를 먼저 반입하고 「에이전트 기본값」의 이미지를 그 주소로 바꾼다. 전에 backend 이미지를 저장해 두었으면 처음 값으로 읽힌다.
3. 3 의 매니페스트를 받아 토큰을 채우고 적용한다. DaemonSet 은 노드를 하나씩 바꾸므로 첫 노드가 메트릭 ▸ **현황**에 보이는지 확인한다. 문제가 있으면 `kubectl -n k8s-monitor-agent rollout undo ds/node-param-agent` 로 되돌린다.

## 문제 해결

| 로그 | 원인 | 조치 |
|---|---|---|
| `보고 실패 HTTP 503 … 미설정` | backend 에 토큰이 없거나 파드가 읽지 못함 | 2 의 파드 확인부터 |
| `보고 실패 HTTP 401 토큰 불일치` | 두 Secret 의 값이 다름 | 에이전트 토큰 바꾸기(아래) |
| `보고 실패 HTTP 404 …` | `PEP_CLUSTER` 가 PEP 에 등록된 클러스터가 아님 | 그 클러스터 화면에서 매니페스트를 다시 받는다 |
| `보고 실패` + 연결·인증서 오류 | 노드에서 PEP 주소에 닿지 않거나 사설 인증서 | `PEP_API_URL` · 방화벽 · `PEP_TLS_VERIFY` |
| `… 읽기 권한이 없습니다(HTTP 403)`(화면의 파드 메트릭) | 매니페스트를 다시 적용하지 않아 조회 권한이 없음 | 매니페스트를 다시 받아 적용 |
| `No module named app.node_param_agent` | 1.x 에이전트의 이미지를 새 backend 로 올렸다 | 위 「1.x Python 에이전트에서 바꾸기」 |
| 파드 `ImagePullBackOff` | 노드가 이미지를 받지 못함 | 이미지 반입 후 `image` 변경 |

`/etc/sysctl.conf` 를 `sed -i` 등으로 바꾸면 에이전트 파드가 한 번 재시작한다(2.3.1 이상, 로그 `다시 연결하려고 재시작합니다`). 파일 하나만 연결해 두어 새 파일을 보려면 다시 연결해야 한다.
시작한 지 10분이 안 됐으면 10분을 채운 뒤 재시작한다.

**매니페스트를 다시 받아 적용하면 토큰이 자리표시자로 덮여 401 이 난다.** 이미지만 올릴 때도 토큰을 채운 뒤 적용한다.

에이전트 토큰만 바꾸기(대상 클러스터에서, `TOKEN` 은 2 에서 확인한 값):

```bash
kubectl -n k8s-monitor-agent patch secret node-param-agent-config --type merge -p "{\"stringData\":{\"NODE_PARAM_INGEST_TOKEN\":\"$TOKEN\"}}"
kubectl -n k8s-monitor-agent rollout restart ds/node-param-agent
```

## 토큰 교체

backend 는 토큰을 하나만 받으므로 교체하는 동안 보고가 401 로 끊긴다. backend(2)를 바꾼 직후 모든 대상 클러스터의 에이전트 토큰을 바꾼다.
끊긴 동안의 메트릭은 다시 채워지지 않는다.
