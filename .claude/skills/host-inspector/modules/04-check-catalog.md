# 04. 통합 검사 카탈로그 (K8S 노드용)

CM·Ambari 항목을 K8S 노드 기준으로 다시 고른 목록. **시드 기본값**이며 기준값은 전부 화면에서 바꾼다(UI-First).
`출처` 열: CM = Host Inspector, AM = Ambari Host Checks, K8S = K8S 노드에만 해당하는 추가 항목.

열 설명
- `scope`: local(노드 단독) / cross(노드 간 비교) / pair(노드 쌍)
- `수집`: agent(노드 파라미터 에이전트 보고 재사용) / ssh(실행 시 SSH) / api(K8S API) / exec(파드 exec)
- 기본 심각도는 위반 시 값. 조건 미해당 노드는 `skip`, 수집 실패는 `error`.

## A. 이름 해석·네트워크

| id | 검사 | scope | 수집 | 수집 명령(읽기 전용) | 판정(기본값) | 심각도 | 출처 |
|---|---|---|---|---|---|---|---|
| `dns.self_fqdn` | 자기 FQDN 정방향 해석이 자기 IP | local | ssh | `hostname -f; getent ahosts "$(hostname -f)"; hostname -I` | 해석 IP ∈ 노드 IP | fail | CM |
| `dns.reverse` | 역방향 조회가 FQDN 과 일치 | local | ssh | `getent hosts <InternalIP>` | 이름 == FQDN(대소문자 무시) | warn | CM·AM |
| `dns.localhost` | localhost → 127.0.0.1 | local | ssh | `getent ahostsv4 localhost` | 127.0.0.1 포함 | warn | CM |
| `dns.etc_hosts` | `/etc/hosts` 에 자기 FQDN 이 127.x 로 묶이지 않음·중복 없음 | local | ssh | `cat /etc/hosts` | 규칙 위반 0 | warn | CM |
| `dns.peer_resolve` | 다른 노드 이름을 정확·제때 해석 | pair | ssh | `for h in <노드들>; do timeout 2 getent hosts $h; done` | 실패율 ≤ `peer_fail_pct`(0%), 1건 응답 ≤ `resolve_ms`(1000) | fail | CM·AM |
| `net.peer_latency` | 노드 쌍 ping 지연·손실 | pair | ssh | `ping -c 5 -i 0.2 -W 1 <peer>` | 손실 ≤ 0%, avg ≤ `latency_ms`(1) — 표본 최대 `pair_sample`(20) | warn | CM 7 |
| `net.firewall` | 호스트 방화벽 상태가 기준과 같음 | local | ssh | `systemctl is-active firewalld nftables iptables 2>/dev/null` | 기준 `firewall_expected`(any\|off\|on) | warn | AM |
| `net.mtu_consistent` | 같은 역할 NIC 의 MTU 일치 | cross | agent/ssh | NIC 스냅샷(`nic:{node}`) 재사용 | 다수결 이탈 | warn | K8S |

## B. 시간

| id | 검사 | scope | 수집 | 수집 명령 | 판정 | 심각도 | 출처 |
|---|---|---|---|---|---|---|---|
| `time.sync_service` | chronyd/ntpd/systemd-timesyncd 중 하나 동작 + 동기화됨 | local | ssh | `timedatectl show -p NTPSynchronized -p Timezone; chronyc tracking 2>/dev/null` | NTPSynchronized=yes | fail | CM·AM |
| `time.offset` | 노드 시각 편차 | cross | ssh | `date +%s.%N` (수집 왕복 시간 보정) | 서버 대비 \|offset\| ≤ `max_offset_ms`(500). CM 의 10분은 Kerberos/etcd 에 너무 느슨 | fail | CM |
| `time.timezone` | TZ 일치 | cross | ssh | 위 `Timezone` | 다수결 이탈 | warn | CM |

## C. 커널·OS 튜닝

| id | 검사 | scope | 수집 | 수집 명령 | 판정 | 심각도 | 출처 |
|---|---|---|---|---|---|---|---|
| `os.swap_off` | 스왑 꺼짐(kubelet 기본 전제) | local | ssh/agent | `swapon --noheadings --show` | 출력 없음(또는 `NodeSwap` 사용 시 skip) | fail | K8S |
| `os.swappiness` | `vm.swappiness` 상한 | local | agent | `/proc/sys/vm/swappiness` | ≤ `swappiness_max`(10) — `NodeParamWatchRule` 로 표현 | warn | CM |
| `os.thp` | THP enabled·defrag | local | ssh | `cat /sys/kernel/mm/transparent_hugepage/{enabled,defrag}` | `[never]` 또는 기준값 `thp_expected`(never\|madvise) | warn | CM·AM |
| `os.sysctl_k8s` | `net.ipv4.ip_forward=1`, `net.bridge.bridge-nf-call-iptables=1`(CNI 따라) | local | agent | `/proc/sys/...` | 규칙 행(`NodeParamWatchRule`) | fail | K8S |
| `os.kernel_bad` | 알려진 문제 커널 아님 | local | api/ssh | `nodeInfo.kernelVersion` / `uname -r` | 금지 목록 `kernel_denylist`(glob) 미포함 | warn | CM |
| `os.kernel_consistent` | 커널 버전 일치 | cross | api | `nodeInfo.kernelVersion` | 다수결 이탈 | warn | CM |
| `os.release_consistent` | OS 이미지 일치 | cross | api | `nodeInfo.osImage` | 다수결 이탈 | warn | CM |
| `os.selinux` | SELinux 모드가 기준과 같음 | local | ssh | `getenforce 2>/dev/null` | 기준 `selinux_expected`(any) | info | AM(umask 류) |
| `os.ulimit_nofile` | 런타임 nofile 한도 | local | ssh | `systemctl show containerd -p LimitNOFILE` | ≥ `nofile_min`(1048576) | warn | K8S |
| `os.umask` | umask | local | ssh | `umask` (로그인 셸) | ≤ `0022` | info | AM |

## D. 버전 일관성 (버전 매트릭스)

| id | 검사 | scope | 수집 | 원본 | 판정 | 심각도 | 출처 |
|---|---|---|---|---|---|---|---|
| `ver.kubelet` | kubelet 버전 | cross | api | `nodeInfo.kubeletVersion` | 다수결 이탈 + 컨트롤 플레인 대비 skew 허용 범위(`kubelet_skew_minor`=3) | fail(skew 초과)/warn | CM |
| `ver.runtime` | containerd 버전 | cross | api | `nodeInfo.containerRuntimeVersion` | 다수결 이탈 | warn | CM |
| `ver.kube_proxy` | kube-proxy(사용 시) | cross | api | DaemonSet 파드 이미지 태그 | 다수결 이탈 | warn | CM |
| `ver.agent` | PEP 노드 에이전트 버전 | cross | agent | `NodeParamAgent.agent_version` | 다수결 이탈·미설치 | warn | CM(agent 동일 버전) |
| `ver.matrix` | (표) 컴포넌트×버전×노드 수 | cross | 위 전부 | — | 2개 이상 버전 행 강조 | — | CM |

## E. 사용자·자원·잔여물

| id | 검사 | scope | 수집 | 수집 명령 | 판정 | 심각도 | 출처 |
|---|---|---|---|---|---|---|---|
| `user.required` | 필수 계정 존재 + UID/GID 일치 | cross | ssh | `getent passwd <목록>; getent group <목록>` | 목록 `required_users`(빈 값 = skip), UID 다수결 이탈 | warn | CM·AM |
| `disk.free` | 마운트별 여유 공간 | local | ssh | `df -P -B1 <경로들>` | `/`, `/var/lib/containerd`, `/var/lib/kubelet`, `/var/lib/etcd`(컨트롤 플레인) ≥ `disk_free_pct`(15%) | warn/fail(≤5%) | AM |
| `disk.inode` | inode 여유 | local | ssh | `df -P -i <경로들>` | ≥ 10% | warn | K8S |
| `proc.conflict` | 충돌 프로세스 | local | ssh | `pgrep -a -x 'dockerd\|kubelet'` 중복 등 | 금지 목록 `proc_denylist` | warn | AM |
| `residue.prejoin` | (노드 추가 전 모드만) 잔여 설정 | local | ssh | `ls /etc/kubernetes/manifests /etc/cni/net.d /var/lib/etcd 2>/dev/null` | 비어 있어야 함 | fail | AM(Folder/Process Issues) |
| `pkg.required` | 필수 패키지 존재(iptables·conntrack·socat 등) | local | ssh | `rpm -q iptables conntrack-tools socat \|\| dpkg -s …` | 목록 `required_packages` 전부 설치 | fail | CM(ECS OS 전제) |
| `pkg.held` | (노드 추가 전) kubeadm/kubelet/kubectl 버전 고정 여부 | local | ssh | `rpm -q ... \|\| dpkg -l ...`, `dnf versionlock list` | 기준 버전 일치 | warn | AM(Package Issues) |

## 조치 안내 예시 (remediation 구조)

```json
{ "check_id": "os.thp",
  "summary": "THP 를 never 로 — 런타임과 부팅 설정 모두",
  "commands": ["echo never > /sys/kernel/mm/transparent_hugepage/enabled",
               "echo never > /sys/kernel/mm/transparent_hugepage/defrag"],
  "persist":  ["grubby --update-kernel=ALL --args=transparent_hugepage=never"],
  "doc_ref":  "docs/..." }
```

- 조치 명령은 **표시만** 한다. "일괄 실행으로 보내기"는 `/bulk-exec` 에 명령·대상 노드를 채워 여는 링크까지.
- 명령 텍스트도 시드일 뿐 화면에서 고친다(배포판마다 다르다).

## 고르지 않은 것과 이유

| 원형 항목 | 제외 이유 |
|---|---|
| Ambari `db_connection_check` | 노드 OS 검사가 아님 — 공통 서비스(`common_services`) 연결 검사 영역 |
| CM Hue Python / parcel 충돌 | Hadoop 전용 |
| Ambari `java_home_check` | K8S 노드에 JDK 전제 없음(필요하면 `custom` 항목으로) |
| Ambari HostCleanup | 파괴적 — 인스펙터 원칙(읽기 전용) 위반 |
