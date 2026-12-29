# 0단계 — Job 설치 시험

> Kubespray 공식 이미지를 K8S Job 으로 돌려 설치가 끝까지 되는지 확인한다. 설계는 [`../README.md`](../README.md) §5.
> **지워도 되는 시험 서버로만 한다.** `install` 은 대상 서버를 바꾼다.

## 준비

- 이미지 `quay.io/kubespray/kubespray:v2.32.0` — 폐쇄망이면 사내 저장소에 옮기고 [`job.yaml`](job.yaml) 의 `image` 를 고친다.
- 폐쇄망이면 `group_vars` 에 Kubespray 의 오프라인 설정(파일·이미지 저장소 주소)이 있어야 한다.
- PEP 클러스터에서 Job 파드가 뜰 수 있는 노드들 → 대상 서버의 SSH 포트 방화벽 허용(사전 작업).
- 대상 서버의 SSH 개인 키(암호 없는 것). root 가 아니면 비밀번호 없이 sudo 가 되는 계정이어야 한다.

## 1. 구성과 키 넣기

환경 파일을 **먼저 GitLab 에 올린 뒤** 그 저장소에서 실행한다. `<커밋>` 의 파일만 묶으므로 커밋하지 않은 수정은 들어가지 않는다.
Kubespray 원본은 이미지에 들어 있으므로 인벤토리 폴더만 묶는다(예: `<폴더>` = `inventory/mycluster`).

```bash
kubectl create namespace pep-build
```

```bash
git archive --format=tar.gz -o config.tgz <커밋>:<폴더>
```

`credentials/` 나 `artifacts/` 가 함께 들어갔는지 `tar tzf config.tgz` 로 확인한다. 압축 파일은 1MiB 를 넘을 수 없다.

```bash
kubectl -n pep-build create secret generic build-config --from-file=config.tgz
```

```bash
kubectl -n pep-build create secret generic build-ssh --from-file=id=<개인 키 파일>
```

`job.yaml` 의 `INVENTORY`, `EXTRA_VARS`, `SSH_USER` 를 맞춘다. `group_vars` 는 인벤토리 파일 옆에 있으면 저절로 읽는다.

## 2. 세 번에 나눠 실행

`STEP` 을 바꿔 가며 한 번씩 돌린다. 앞이 성공해야 다음으로 간다.

| STEP | 하는 일 | 서버 변경 |
|---|---|---|
| `check` | 플레이북 문법, 호스트 목록, K8S 버전이 고정돼 있는지 확인. 서버에 접속하지 않는다 | 없음 |
| `ping` | 모든 서버에 SSH 와 sudo 확인 | 없음 |
| `install` | 설치 | **있음** |

```bash
kubectl create -f job.yaml
```

```bash
kubectl -n pep-build logs -f job/<위에서 나온 Job 이름>
```

## 3. 확인할 것

- [ ] `check` 의 K8S 버전이 의도한 버전인가
- [ ] `install` 마지막 `PLAY RECAP` 에서 모든 호스트가 `failed=0`, `unreachable=0` 인가
- [ ] 설치 중 PEP backend 를 재시작해도 Job 이 계속 도는가
- [ ] 같은 커밋으로 `install` 을 한 번 더 돌려도 성공하는가 — `credentials/` 를 보관해야 하는지 여기서 정한다
- [ ] 걸린 시간, 가장 많이 쓴 메모리, 로그 크기

## 4. 정리

```bash
kubectl delete namespace pep-build
```
