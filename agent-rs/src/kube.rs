//! 이 노드의 파드 — API 서버의 파드 목록(`spec.nodeName` = 이 노드)과 kubelet `/stats/summary` 를 읽어 보기별 표로 만든다.
//!
//! 파드 전부를 보내면 노드마다 수백 줄이 이력에 쌓인다. 노드 합계와, 문제가 있거나 많이 쓰는 것만 이름별로 보낸다.
use crate::metrics::HTTP_BODY_MAX;
use crate::report::build_agent;
use chrono::{DateTime, Utc};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Deserializer};
use std::cell::OnceCell;
use std::collections::HashMap;
use std::io::{BufReader, Read};
use std::path::{Path, PathBuf};
use std::time::Duration;

const SERVICE_ACCOUNT: &str = "/var/run/secrets/kubernetes.io/serviceaccount";
const TIMEOUT: Duration = Duration::from_secs(5);
/// 「최근」 재시작으로 보는 시간(분).
const RECENT_MINUTES: f64 = 60.0;
const PROBLEM_MAX: usize = 50;
const USAGE_MAX: usize = 10;
const RATIO_MAX: usize = 20;
const REAPPLY: &str = "설치 매니페스트를 다시 적용하세요";

/// Go 는 빈 목록을 `null` 로 보내기도 한다.
fn list<'de, D: Deserializer<'de>, T: Deserialize<'de>>(d: D) -> Result<Vec<T>, D::Error> {
    Ok(Option::deserialize(d)?.unwrap_or_default())
}

#[derive(Deserialize)]
struct PodList {
    #[serde(deserialize_with = "list")]
    items: Vec<Pod>,
}

#[derive(Deserialize)]
struct Pod {
    metadata: Meta,
    #[serde(default)]
    spec: Spec,
    #[serde(default)]
    status: Status,
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
struct Meta {
    name: String,
    namespace: String,
    creation_timestamp: Option<String>,
    deletion_timestamp: Option<String>,
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct Spec {
    #[serde(deserialize_with = "list")]
    containers: Vec<Container>,
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct Container {
    name: String,
    resources: Resources,
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct Resources {
    limits: HashMap<String, String>,
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
struct Status {
    phase: String,
    conditions: Vec<Condition>,
    init_container_statuses: Vec<ContainerStatus>,
    container_statuses: Vec<ContainerStatus>,
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
struct Condition {
    r#type: String,
    status: String,
    last_transition_time: Option<String>,
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
struct ContainerStatus {
    restart_count: u64,
    state: State,
    last_state: State,
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct State {
    waiting: Option<Reason>,
    terminated: Option<Reason>,
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
struct Reason {
    reason: String,
    finished_at: Option<String>,
}

#[derive(Deserialize)]
struct Summary {
    #[serde(default, deserialize_with = "list")]
    pods: Vec<PodStats>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PodStats {
    pod_ref: Ref,
    #[serde(default)]
    cpu: Cpu,
    #[serde(default)]
    memory: Memory,
    #[serde(default, deserialize_with = "list")]
    containers: Vec<ContainerStats>,
    #[serde(default, deserialize_with = "list")]
    volume: Vec<Volume>,
}

#[derive(Deserialize)]
struct Ref {
    name: String,
    namespace: String,
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct Cpu {
    usage_nano_cores: Option<u64>,
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct Memory {
    working_set_bytes: Option<u64>,
}

#[derive(Deserialize)]
struct ContainerStats {
    name: String,
    #[serde(default)]
    memory: Memory,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Volume {
    pvc_ref: Option<Ref>,
    used_bytes: Option<u64>,
    available_bytes: Option<u64>,
    capacity_bytes: Option<u64>,
    inodes_used: Option<u64>,
    inodes: Option<u64>,
}

impl Pod {
    fn name(&self) -> String {
        format!("{}/{}", self.metadata.namespace, self.metadata.name)
    }

    fn containers(&self) -> impl Iterator<Item = &ContainerStatus> {
        let s = &self.status;
        s.init_container_statuses
            .iter()
            .chain(&s.container_statuses)
    }

    /// 멈춰 있는 컨테이너의 까닭.
    fn stopped(&self) -> Option<&str> {
        self.containers()
            .filter_map(|c| c.state.waiting.as_ref().or(c.state.terminated.as_ref()))
            .filter(|w| w.reason != "Completed") // 끝난 초기화 컨테이너
            .map(|w| w.reason.as_str())
            .find(|r| !r.is_empty())
    }

    fn ready(&self) -> Option<&Condition> {
        self.status.conditions.iter().find(|c| c.r#type == "Ready")
    }

    /// 끝났거나 지우는 중인 파드는 준비를 기다리지 않는다.
    fn unready(&self) -> bool {
        self.metadata.deletion_timestamp.is_none()
            && !matches!(self.status.phase.as_str(), "Succeeded" | "Failed")
            && self.ready().is_none_or(|c| c.status != "True")
    }

    fn unready_minutes(&self, now: DateTime<Utc>) -> f64 {
        let since = self.ready().and_then(|c| c.last_transition_time.as_deref());
        minutes_since(since.or(self.metadata.creation_timestamp.as_deref()), now).unwrap_or(0.0)
    }

    /// 최근에 끝나 다시 시작한 컨테이너 — (지난 분, 끝난 까닭). 가장 최근 것.
    fn restarted(&self, now: DateTime<Utc>) -> Option<(f64, &str)> {
        self.containers()
            .filter(|c| c.restart_count > 0)
            .filter_map(|c| c.last_state.terminated.as_ref())
            .filter_map(|t| {
                Some((
                    minutes_since(t.finished_at.as_deref(), now)?,
                    t.reason.as_str(),
                ))
            })
            .filter(|(m, _)| *m <= RECENT_MINUTES)
            .min_by(|a, b| a.0.total_cmp(&b.0))
    }
}

fn minutes_since(at: Option<&str>, now: DateTime<Utc>) -> Option<f64> {
    let at = DateTime::parse_from_rfc3339(at?).ok()?;
    Some(((now - at.with_timezone(&Utc)).num_seconds() as f64 / 60.0).max(0.0))
}

/// 쿠버네티스 수량(`500m`·`128Mi`·`1e3`) → 숫자.
fn quantity(text: &str) -> Option<f64> {
    const UNITS: [(&str, f64); 15] = [
        ("Ki", 1024.0),
        ("Mi", 1048576.0),
        ("Gi", 1073741824.0),
        ("Ti", 1099511627776.0),
        ("Pi", 1125899906842624.0),
        ("Ei", 1152921504606846976.0),
        ("n", 1e-9),
        ("u", 1e-6),
        ("m", 1e-3),
        ("k", 1e3),
        ("M", 1e6),
        ("G", 1e9),
        ("T", 1e12),
        ("P", 1e15),
        ("E", 1e18),
    ];
    let (number, unit) = UNITS
        .iter()
        .find_map(|(s, m)| text.strip_suffix(s).map(|n| (n, *m)))
        .unwrap_or((text, 1.0));
    number.parse::<f64>().ok().map(|n| n * unit)
}

/// 값이 큰 순으로 `max` 줄.
fn top(mut rows: Vec<(f64, String)>, max: usize) -> String {
    rows.sort_by(|a, b| b.0.total_cmp(&a.0).then_with(|| a.1.cmp(&b.1)));
    rows.into_iter().take(max).map(|(_, l)| l + "\n").collect()
}

fn word(reason: &str) -> &str {
    if reason.is_empty() {
        "-"
    } else {
        reason
    }
}

fn status(pods: &[Pod], now: DateTime<Utc>) -> String {
    let count = |f: &dyn Fn(&Pod) -> bool| pods.iter().filter(|p| f(p)).count();
    let phase = |name: &'static str| {
        count(&move |p| p.metadata.deletion_timestamp.is_none() && p.status.phase == name)
    };
    let waiting = |names: &[&str]| {
        count(&|p| {
            p.containers()
                .filter_map(|c| c.state.waiting.as_ref())
                .any(|w| names.contains(&w.reason.as_str()))
        })
    };
    let restarted = |oom: bool| {
        count(&|p| {
            p.containers()
                .filter(|c| c.restart_count > 0)
                .filter_map(|c| c.last_state.terminated.as_ref())
                .any(|t| {
                    (!oom || t.reason == "OOMKilled")
                        && minutes_since(t.finished_at.as_deref(), now)
                            .is_some_and(|m| m <= RECENT_MINUTES)
                })
        })
    };
    [
        ("total", count(&|p| p.status.phase != "Succeeded")),
        ("running", phase("Running")),
        ("pending", phase("Pending")),
        ("failed", phase("Failed")),
        ("unready", count(&Pod::unready)),
        (
            "terminating",
            count(&|p| p.metadata.deletion_timestamp.is_some()),
        ),
        ("crashloop", waiting(&["CrashLoopBackOff"])),
        (
            "image_pull",
            waiting(&["ErrImagePull", "ImagePullBackOff", "InvalidImageName"]),
        ),
        ("restarted", restarted(false)),
        ("oom_killed", restarted(true)),
    ]
    .iter()
    .map(|(k, v)| format!("{k} {v}\n"))
    .collect()
}

fn unready(pods: &[Pod], now: DateTime<Utc>) -> String {
    let rows = pods.iter().filter(|p| p.unready()).map(|p| {
        let m = p.unready_minutes(now);
        let why = p.stopped().unwrap_or(&p.status.phase);
        (m, format!("{} {m:.1} {}", p.name(), word(why)))
    });
    top(rows.collect(), PROBLEM_MAX)
}

fn restarts(pods: &[Pod], now: DateTime<Utc>) -> String {
    let rows = pods.iter().filter_map(|p| {
        let (ago, why) = p.restarted(now)?;
        let n: u64 = p.containers().map(|c| c.restart_count).sum();
        Some((n as f64, format!("{} {n} {ago:.1} {}", p.name(), word(why))))
    });
    top(rows.collect(), PROBLEM_MAX)
}

fn usage(s: &Summary, value: impl Fn(&PodStats) -> Option<f64>) -> String {
    let rows = s.pods.iter().filter_map(|p| {
        let v = value(p)?;
        Some((v, format!("{}/{} {v}", p.pod_ref.namespace, p.pod_ref.name)))
    });
    top(rows.collect(), USAGE_MAX)
}

/// 메모리 한도가 있는 컨테이너만 — 한도가 없으면 비율을 낼 수 없다.
fn memory_limit(pods: &[Pod], s: &Summary) -> String {
    let mut limits: HashMap<(String, &str), f64> = HashMap::new();
    for p in pods {
        for c in &p.spec.containers {
            if let Some(v) = c.resources.limits.get("memory").and_then(|q| quantity(q)) {
                if v > 0.0 {
                    limits.insert((p.name(), &c.name), v);
                }
            }
        }
    }
    let mut rows = Vec::new();
    for p in &s.pods {
        let pod = format!("{}/{}", p.pod_ref.namespace, p.pod_ref.name);
        for c in &p.containers {
            let key = (pod.clone(), c.name.as_str());
            if let (Some(used), Some(limit)) = (c.memory.working_set_bytes, limits.get(&key)) {
                rows.push((
                    used as f64 / limit,
                    format!("{pod}/{} {used} {limit}", c.name),
                ));
            }
        }
    }
    top(rows, RATIO_MAX)
}

fn volumes(s: &Summary) -> String {
    let mut seen: HashMap<String, (f64, String)> = HashMap::new();
    for v in s.pods.iter().flat_map(|p| &p.volume) {
        let (Some(pvc), Some(used), Some(free)) = (&v.pvc_ref, v.used_bytes, v.available_bytes)
        else {
            continue;
        };
        let name = format!("{}/{}", pvc.namespace, pvc.name);
        let line = format!(
            "{name} {used} {free} {} {} {}",
            v.capacity_bytes.unwrap_or(used + free),
            v.inodes_used.unwrap_or(0),
            v.inodes.unwrap_or(0)
        );
        // 한 볼륨을 여러 파드가 쓰면 같은 값이 되풀이된다
        seen.insert(name, (used as f64 / (used + free).max(1) as f64, line));
    }
    top(seen.into_values().collect(), RATIO_MAX)
}

/// 보고 1건 동안 한 번만 읽는다 — 보기가 여럿이어도 API 서버와 kubelet 에는 요청이 한 번씩만 간다.
pub struct Reader {
    node: String,
    api: Option<String>,
    kubelet: String,
    account: PathBuf,
    pods: OnceCell<Result<Vec<Pod>, String>>,
    summary: OnceCell<Result<Summary, String>>,
}

impl Reader {
    pub fn new(node: &str, api: Option<String>, kubelet: String, account: &Path) -> Self {
        Reader {
            node: node.into(),
            api,
            kubelet,
            account: account.into(),
            pods: OnceCell::new(),
            summary: OnceCell::new(),
        }
    }

    /// 파드 안 표준 환경 변수로 — `KUBELET_URL` 은 kubelet 이 루프백에서 듣지 않는 노드에서 바꾼다.
    pub fn from_env(node: &str) -> Self {
        let var = |k: &str| std::env::var(k).ok().filter(|v| !v.is_empty());
        let api = var("KUBERNETES_SERVICE_HOST").map(|h| {
            let port = var("KUBERNETES_SERVICE_PORT").unwrap_or_else(|| "443".into());
            if h.contains(':') {
                format!("https://[{h}]:{port}")
            } else {
                format!("https://{h}:{port}")
            }
        });
        let kubelet = var("KUBELET_URL").unwrap_or_else(|| "https://127.0.0.1:10250".into());
        Self::new(node, api, kubelet, Path::new(SERVICE_ACCOUNT))
    }

    fn get<T: DeserializeOwned>(
        &self,
        what: &str,
        agent: &ureq::Agent,
        url: &str,
        query: &[(&str, &str)],
    ) -> Result<T, String> {
        // 토큰은 kubelet 이 주기적으로 바꿔 놓는다 — 읽을 때마다 다시 연다
        let token = std::fs::read_to_string(self.account.join("token"))
            .map_err(|_| format!("쿠버네티스 토큰이 없습니다 — {REAPPLY}"))?;
        let mut req = agent
            .get(url)
            .set("Authorization", &format!("Bearer {}", token.trim()))
            .set("Accept", "application/json");
        for (k, v) in query {
            req = req.query(k, v);
        }
        let resp = req.call().map_err(|e| match e {
            ureq::Error::Status(code @ (401 | 403), _) => {
                format!("{what} 읽기 권한이 없습니다(HTTP {code}) — {REAPPLY}")
            }
            ureq::Error::Status(code, _) => format!("{what} 응답 HTTP {code}"),
            ureq::Error::Transport(t) => format!("{what} 에 연결할 수 없습니다: {t}"),
        })?;
        serde_json::from_reader(BufReader::new(resp.into_reader().take(HTTP_BODY_MAX)))
            .map_err(|e| format!("{what} 응답 해석 실패: {e}"))
    }

    fn pods(&self) -> Result<&Vec<Pod>, String> {
        let read = || {
            let api = self
                .api
                .as_ref()
                .ok_or("쿠버네티스 파드 안에서 실행한 것이 아닙니다")?;
            let ca = self.account.join("ca.crt");
            if !ca.exists() {
                return Err(format!("쿠버네티스 인증서가 없습니다 — {REAPPLY}"));
            }
            let agent = build_agent(true, Some(&ca.to_string_lossy()), TIMEOUT)?;
            let field = format!("spec.nodeName={}", self.node);
            // resourceVersion=0 — etcd 까지 가지 않고 API 서버의 캐시에서 읽는다
            let query = [("fieldSelector", field.as_str()), ("resourceVersion", "0")];
            self.get::<PodList>("API 서버", &agent, &format!("{api}/api/v1/pods"), &query)
                .map(|l| l.items)
        };
        self.pods.get_or_init(read).as_ref().map_err(Clone::clone)
    }

    fn summary(&self) -> Result<&Summary, String> {
        let read = || {
            // kubelet 의 기본 인증서는 자체 서명이라 검증할 수 없다 — 노드 자신에게만 보낸다
            let agent = build_agent(false, None, TIMEOUT)?;
            self.get(
                "kubelet",
                &agent,
                &format!("{}/stats/summary", self.kubelet),
                &[],
            )
        };
        self.summary
            .get_or_init(read)
            .as_ref()
            .map_err(Clone::clone)
    }

    /// 열 순서는 서버의 기본 정의(`node_metrics/catalog.py`)와 맞춘다.
    pub fn view(&self, name: &str) -> Result<String, String> {
        let now = Utc::now();
        match name {
            "status" => Ok(status(self.pods()?, now)),
            "unready" => Ok(unready(self.pods()?, now)),
            "restarts" => Ok(restarts(self.pods()?, now)),
            "cpu" => Ok(usage(self.summary()?, |p| {
                p.cpu.usage_nano_cores.map(|n| n as f64 / 1e9)
            })),
            "memory" => Ok(usage(self.summary()?, |p| {
                p.memory.working_set_bytes.map(|b| b as f64)
            })),
            "memory-limit" => Ok(memory_limit(self.pods()?, self.summary()?)),
            "volumes" => Ok(volumes(self.summary()?)),
            other => Err(format!("이 에이전트가 모르는 파드 보기입니다: {other}")),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn at(minutes: i64) -> String {
        (Utc::now() - chrono::Duration::minutes(minutes)).to_rfc3339()
    }

    fn pods() -> Vec<Pod> {
        let ready =
            |s: &str, m: i64| json!([{"type": "Ready", "status": s, "lastTransitionTime": at(m)}]);
        let list = json!({"kind": "PodList", "items": [
            {"metadata": {"name": "ok", "namespace": "a", "managedFields": [{"x": 1}]},
             "spec": {"containers": [{"name": "app", "resources": {"limits": {"memory": "1Gi", "cpu": "500m"}}}, {"name": "side"}]},
             "status": {"phase": "Running", "conditions": ready("True", 90), "containerStatuses": [
                {"restartCount": 3, "state": {"running": {}}, "lastState": {"terminated": {"reason": "Error", "finishedAt": at(180)}}}]}},
            {"metadata": {"name": "loop", "namespace": "a"},
             "status": {"phase": "Running", "conditions": ready("False", 20), "containerStatuses": [
                {"restartCount": 7, "state": {"waiting": {"reason": "CrashLoopBackOff"}},
                 "lastState": {"terminated": {"reason": "OOMKilled", "finishedAt": at(5)}}}]}},
            {"metadata": {"name": "pull", "namespace": "b", "creationTimestamp": at(3)},
             "status": {"phase": "Pending", "containerStatuses": [{"restartCount": 0, "state": {"waiting": {"reason": "ImagePullBackOff"}}}]}},
            {"metadata": {"name": "job", "namespace": "b"}, "status": {"phase": "Succeeded", "conditions": ready("False", 500)}},
            {"metadata": {"name": "evicted", "namespace": "b"}, "status": {"phase": "Failed"}},
            {"metadata": {"name": "bye", "namespace": "b", "deletionTimestamp": at(1)},
             "status": {"phase": "Running", "conditions": ready("False", 1)}},
        ]});
        serde_json::from_value::<PodList>(list).unwrap().items
    }

    fn stats() -> Summary {
        let pvc = |used: u64, free: u64| json!({"name": "data", "pvcRef": {"name": "data", "namespace": "a"}, "usedBytes": used, "availableBytes": free, "capacityBytes": 1000, "inodesUsed": 5, "inodes": 50});
        serde_json::from_value(json!({"node": {}, "pods": [
            {"podRef": {"name": "ok", "namespace": "a", "uid": "1"}, "cpu": {"usageNanoCores": 250000000u64}, "memory": {"workingSetBytes": 700},
             "containers": [{"name": "app", "memory": {"workingSetBytes": 536870912u64}}, {"name": "side", "memory": {"workingSetBytes": 1}}],
             "volume": [pvc(900, 50), {"name": "tmp", "usedBytes": 1, "availableBytes": 1}]},
            {"podRef": {"name": "loop", "namespace": "a", "uid": "2"}, "containers": null, "volume": [pvc(900, 50)]},
        ]}))
        .unwrap()
    }

    #[test]
    fn views() {
        let (pods, stats, now) = (pods(), stats(), Utc::now());
        assert_eq!(
            status(&pods, now),
            "total 5\nrunning 2\npending 1\nfailed 1\nunready 2\nterminating 1\ncrashloop 1\nimage_pull 1\nrestarted 1\noom_killed 1\n"
        );
        assert_eq!(
            unready(&pods, now),
            "a/loop 20.0 CrashLoopBackOff\nb/pull 3.0 ImagePullBackOff\n"
        );
        assert_eq!(restarts(&pods, now), "a/loop 7 5.0 OOMKilled\n");
        assert_eq!(
            usage(&stats, |p| p.cpu.usage_nano_cores.map(|n| n as f64 / 1e9)),
            "a/ok 0.25\n"
        );
        assert_eq!(
            memory_limit(&pods, &stats),
            "a/ok/app 536870912 1073741824\n"
        );
        assert_eq!(volumes(&stats), "a/data 900 50 1000 5 50\n");
    }

    #[test]
    fn quantities() {
        for (text, want) in [
            ("128Mi", 134217728.0),
            ("500m", 0.5),
            ("2", 2.0),
            ("1e3", 1000.0),
            ("1G", 1e9),
        ] {
            assert_eq!(quantity(text), Some(want), "{text}");
        }
        assert_eq!(quantity("x"), None);
    }

    #[test]
    fn missing_token_says_what_to_do() {
        let r = Reader::new("n1", None, "https://127.0.0.1:1".into(), Path::new("/none"));
        assert!(r.view("cpu").unwrap_err().contains("매니페스트"));
        assert!(r.view("nope").is_err());
    }
}
