//! 노드 메트릭 — 서버가 내려준 읽기 대상만 읽어 **원문 그대로** 보낸다. 값 추출·계산·판정은 서버가 한다.
//!
//! 셸이나 외부 프로그램을 실행하지 않는다. 파일은 `/proc`·`/sys` 안의 허용된 경로만([`check_path`]), HTTP 는 이 노드의
//! `/metrics` 만([`check_url`]) 읽는다.
use crate::kube;
use crate::sysctl;
use crate::tcp;
use crate::util::io_reason;
use serde_json::{json, Map, Value};
use std::fs;
use std::io::{BufRead, BufReader, Read};
use std::net::ToSocketAddrs;
use std::os::unix::fs::{MetadataExt, OpenOptionsExt};
use std::path::{Path, PathBuf};
use std::sync::mpsc;
use std::time::{Duration, Instant};

/// 줄 거르기 전 읽는 상한 — CPU 가 많은 노드의 `/proc/stat` 도 들어간다.
const READ_MAX: u64 = 1024 * 1024;
/// 읽기 1건이 보내는 원문 상한.
const RAW_MAX: usize = 32 * 1024;
const TARGET_MAX: usize = 64;
const DNS_TIMEOUT: Duration = Duration::from_secs(5);
const HTTP_TIMEOUT: Duration = Duration::from_secs(5);
/// HTTP 응답에서 읽는 상한.
pub const HTTP_BODY_MAX: u64 = 32 * 1024 * 1024;
/// 읽기를 멈추고 기다리게 하는 파일(커널 로그·추적 파이프)과 키 목록.
const DENY_PREFIX: [&str; 6] = [
    "/proc/kmsg",
    "/proc/kcore",
    "/proc/key",
    "/proc/sysrq-trigger",
    "/sys/kernel/debug",
    "/sys/kernel/tracing",
];
const PROCESS_FILES: [&str; 7] = [
    "stat",
    "statm",
    "status",
    "limits",
    "mounts",
    "io",
    "schedstat",
];

#[derive(Clone, PartialEq, Debug)]
pub struct Source {
    pub key: String,
    /// 읽기 정의의 판(버전) — 그대로 돌려보내 서버가 옛 정의로 읽은 원문을 가려낸다.
    pub rev: String,
    pub kind: String,
    pub targets: Vec<String>,
    /// 이 문자열로 시작하는 줄만 보낸다. ` *` 로 시작하면 줄 앞 공백을 건너뛰고 견준다. 비면 전부.
    pub lines: Vec<String>,
}

/// 에이전트 자신의 보고 기록 — 직전 보고까지의 누계와 마지막 측정값.
#[derive(Default)]
pub struct SendStats {
    pub bytes: u64,
    pub ok: u64,
    pub failed: u64,
    pub duration_ms: Option<f64>,
    /// 서버 처리 시간을 뺀 왕복 시간.
    pub latency_ms: Option<f64>,
    /// 이 노드 시각 − PEP 서버 시각.
    pub offset_ms: Option<f64>,
}

impl SendStats {
    /// 보고 1건 성공 — `sent`/`received` 는 이 노드의 벽시계(초), 서버 시각은 응답의 `server_received`·`server_sent`.
    pub fn succeed(
        &mut self,
        bytes: usize,
        sent: f64,
        received: f64,
        took: Duration,
        resp: &Value,
    ) {
        self.ok += 1;
        self.bytes += bytes as u64;
        let total = took.as_secs_f64() * 1000.0;
        self.duration_ms = Some(total);
        let at = |k: &str| resp.get(k).and_then(Value::as_f64);
        if let (Some(r), Some(s)) = (at("server_received"), at("server_sent")) {
            self.latency_ms = Some((total - (s - r) * 1000.0).max(0.0));
            self.offset_ms = Some(((sent - r) + (received - s)) / 2.0 * 1000.0);
        }
    }
}

pub struct Env<'a> {
    /// `/proc`·`/sys` 가 있는 곳(운영은 `/`).
    pub root: &'a Path,
    pub host_root: &'a Path,
    pub proc_sys: &'a Path,
    pub node: &'a str,
    pub host_ip: &'a str,
    pub kube: &'a kube::Reader,
    pub stats: &'a SendStats,
}

pub fn parse_sources(v: Option<&Value>) -> Vec<Source> {
    let strings = |t: &Map<String, Value>, k: &str| -> Vec<String> {
        t.get(k)
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .filter_map(|x| x.as_str().map(String::from))
            .collect()
    };
    let text = |t: &Map<String, Value>, k: &str| {
        t.get(k).and_then(Value::as_str).unwrap_or("").to_string()
    };
    v.and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(Value::as_object)
        .map(|t| Source {
            key: text(t, "key"),
            rev: text(t, "rev"),
            kind: text(t, "kind"),
            targets: strings(t, "targets"),
            lines: strings(t, "lines"),
        })
        .filter(|s| !s.key.is_empty())
        .collect()
}

/// 다른 프로그램의 응답을 기다리는 읽기 — 몇 초씩 늦어질 수 있다.
fn waits(s: &Source) -> bool {
    matches!(s.kind.as_str(), "dns" | "http" | "pods")
}

/// `{boot_sec, sources: {key: {rev, items: [{target, raw | error}]}}}`
///
/// 서버는 `boot_sec` 의 간격으로 초당 값을 낸다. 커널 누적값을 읽는 때와 어긋나지 않게 시각을 먼저 재고, 기다리는 읽기는 뒤로 미룬다.
pub fn collect(sources: &[Source], env: &Env) -> Value {
    let boot = boot_seconds();
    let mut out = Map::new();
    let (slow, local): (Vec<&Source>, Vec<&Source>) = sources.iter().partition(|s| waits(s));
    for s in local.into_iter().chain(slow) {
        let items: Vec<Value> = read(s, env)
            .into_iter()
            .map(|(target, r)| match r {
                Ok(raw) => json!({"target": target, "raw": raw}),
                Err(e) => json!({"target": target, "error": e}),
            })
            .collect();
        out.insert(s.key.clone(), json!({"rev": s.rev, "items": items}));
    }
    json!({"boot_sec": boot, "sources": out})
}

type Item = (String, Result<String, String>);

fn read(s: &Source, env: &Env) -> Vec<Item> {
    match s.kind.as_str() {
        "file" => read_files(s, env.root),
        "sysctl" => vec![(String::new(), read_sysctl(&s.targets, env.proc_sys))],
        "statfs" => s
            .targets
            .iter()
            .map(|t| (t.clone(), statfs(t, env.host_root)))
            .collect(),
        "dns" => s
            .targets
            .iter()
            .map(|t| (t.clone(), resolve(&t.replace("{node}", env.node))))
            .collect(),
        "nproc" => vec![(String::new(), Ok(format!("{}\n", cpu_count())))],
        "clock" => vec![(String::new(), Ok(clock(env.stats)))],
        "tcp" => vec![(String::new(), tcp::summary())],
        "http" => s
            .targets
            .iter()
            .map(|t| (t.clone(), scrape(t, &s.lines, env.host_ip)))
            .collect(),
        "pods" => s
            .targets
            .iter()
            .map(|t| (t.clone(), env.kube.view(t)))
            .collect(),
        "self" => vec![(String::new(), agent_self(env.stats))],
        other => vec![(
            String::new(),
            Err(format!("이 에이전트가 모르는 읽기 방식입니다: {other}")),
        )],
    }
}

// ── 파일 ────────────────────────────────────────────────────────────────────

/// `/proc`·`/sys` 안의 허용된 경로인지. 프로세스별 경로는 환경 변수·메모리·루트 디렉터리로 이어지므로 통계 파일만 연다.
pub fn check_path(path: &str) -> Result<(), String> {
    if !(path.starts_with("/proc/") || path.starts_with("/sys/"))
        || path.split('/').any(|p| p == "..")
    {
        return Err("/proc·/sys 안의 파일만 읽습니다".into());
    }
    if DENY_PREFIX.iter().any(|d| path.starts_with(d)) {
        return Err("읽지 않는 경로입니다".into());
    }
    let mut parts = path.trim_start_matches("/proc/").splitn(2, '/');
    let first = parts.next().unwrap_or("");
    let process = path.starts_with("/proc/")
        && (first == "self"
            || first == "thread-self"
            || first.starts_with(|c: char| c.is_ascii_digit() || matches!(c, '*' | '?' | '[')));
    if process {
        let rest = parts.next().unwrap_or("");
        if !(rest.starts_with("net/") || PROCESS_FILES.contains(&rest)) {
            return Err("프로세스 경로는 통계 파일만 읽습니다".into());
        }
    }
    Ok(())
}

fn read_files(s: &Source, root: &Path) -> Vec<Item> {
    let mut out = Vec::new();
    for t in &s.targets {
        if let Err(e) = check_path(t) {
            out.push((t.clone(), Err(e)));
            continue;
        }
        if !t.contains(['*', '?', '[']) {
            out.push((t.clone(), read_file(t, root, &s.lines)));
            continue;
        }
        let pattern = root.join(t.trim_start_matches('/'));
        let mut found: Vec<PathBuf> = glob::glob(&pattern.to_string_lossy())
            .map(|g| g.flatten().take(TARGET_MAX + 1).collect())
            .unwrap_or_default();
        found.sort();
        for p in found {
            let shown = strip_root(&p, root);
            out.push((shown.clone(), read_file(&shown, root, &s.lines)));
        }
    }
    if out.is_empty() {
        out.push((String::new(), Err("맞는 파일이 없습니다".into())));
    }
    if out.len() > TARGET_MAX {
        out.truncate(TARGET_MAX - 1);
        let over = format!("파일은 {}개까지만 읽습니다", TARGET_MAX - 1);
        out.push((String::new(), Err(over)));
    }
    out
}

fn strip_root(p: &Path, root: &Path) -> String {
    format!("/{}", p.strip_prefix(root).unwrap_or(p).display())
}

fn line_matches(line: &str, prefix: &str) -> bool {
    match prefix.strip_prefix(" *") {
        Some(p) => line.trim_start_matches(' ').starts_with(p),
        None => line.starts_with(prefix),
    }
}

fn read_file(path: &str, root: &Path, lines: &[String]) -> Result<String, String> {
    let err = |e: std::io::Error| match e.kind() {
        std::io::ErrorKind::NotFound => "파일이 없습니다".to_string(),
        std::io::ErrorKind::PermissionDenied => "읽기 권한이 없습니다".to_string(),
        _ => io_reason(&e),
    };
    // 심볼릭 링크를 풀어 허용 범위를 다시 확인한다(`/proc/1/root` 같은 우회 방지).
    let real = fs::canonicalize(root.join(path.trim_start_matches('/'))).map_err(err)?;
    let real_root = fs::canonicalize(root).map_err(err)?;
    check_path(&strip_root(&real, &real_root))?;
    if !real.is_file() {
        return Err("일반 파일이 아닙니다".into());
    }
    let mut buf = Vec::new();
    fs::OpenOptions::new()
        .read(true)
        .custom_flags(libc::O_NONBLOCK)
        .open(&real)
        .and_then(|f| f.take(READ_MAX).read_to_end(&mut buf))
        .map_err(err)?;
    let text = String::from_utf8_lossy(&buf);
    let mut out = String::new();
    for line in text.lines() {
        if !lines.is_empty() && !lines.iter().any(|p| line_matches(line, p)) {
            continue;
        }
        if out.len() + line.len() + 1 > RAW_MAX {
            break;
        }
        out.push_str(line);
        out.push('\n');
    }
    if out.is_empty() && !lines.is_empty() {
        return Err("조건에 맞는 줄이 없습니다".into());
    }
    Ok(out)
}

/// `sysctl <키…>` 와 같은 출력. 없는 키(모듈 미적재)는 줄을 빼고, 하나도 없으면 오류.
fn read_sysctl(keys: &[String], proc_sys: &Path) -> Result<String, String> {
    let safe: Vec<String> = keys
        .iter()
        .filter(|k| k.split('.').all(|p| !p.is_empty()) && !k.contains('/'))
        .cloned()
        .collect();
    let (values, errors) = sysctl::read_runtime(&safe, proc_sys);
    let out: String = values
        .iter()
        .filter_map(|(k, v)| v.as_str().map(|v| format!("{k} = {v}\n")))
        .collect();
    if out.is_empty() {
        return Err(errors
            .first()
            .cloned()
            .unwrap_or_else(|| "커널에 없는 키입니다".into()));
    }
    Ok(out)
}

// ── 파일시스템 ──────────────────────────────────────────────────────────────

/// 호스트 마운트 → 컨테이너 안 경로. `/` 는 루트에 있는 `/etc/sysctl.d` 마운트로 잰다(호스트 루트 전체를 마운트하지 않는다).
fn mounted_path(mount: &str, host_root: &Path) -> PathBuf {
    if mount == "/" && host_root != Path::new("/") {
        host_root.join("etc/sysctl.d")
    } else {
        host_root.join(mount.trim_start_matches('/'))
    }
}

fn statfs(mount: &str, host_root: &Path) -> Result<String, String> {
    if !mount.starts_with('/') || mount.split('/').any(|p| p == "..") {
        return Err("절대 경로가 아닙니다".into());
    }
    let p = mounted_path(mount, host_root);
    let not_mounted =
        || "에이전트에 연결되지 않은 경로입니다 — 설치 매니페스트를 다시 적용하세요".to_string();
    let dev = fs::metadata(&p).map_err(|_| not_mounted())?.dev();
    // 연결되지 않은 경로는 컨테이너 자신의 파일시스템 값이 나온다 — 노드 값으로 오해하지 않게 막는다.
    if host_root != Path::new("/") && fs::metadata("/").map(|m| m.dev()).ok() == Some(dev) {
        return Err(not_mounted());
    }
    let c = std::ffi::CString::new(p.to_string_lossy().as_bytes()).map_err(|e| e.to_string())?;
    // SAFETY: c 는 NUL 로 끝나는 경로, st 는 statvfs 가 채우는 구조체다.
    let st = unsafe {
        let mut st: libc::statvfs = std::mem::zeroed();
        if libc::statvfs(c.as_ptr(), &mut st) != 0 {
            return Err(io_reason(&std::io::Error::last_os_error()));
        }
        st
    };
    let unit = if st.f_frsize > 0 {
        st.f_frsize
    } else {
        st.f_bsize
    };
    let mut out = format!(
        "block_size {unit}\nblocks {}\nblocks_free {}\nblocks_available {}\ninodes {}\ninodes_free {}\n",
        st.f_blocks, st.f_bfree, st.f_bavail, st.f_files, st.f_ffree
    );
    let mounts = fs::read_to_string("/proc/self/mountinfo").unwrap_or_default();
    if let Some(ro) = read_only(&mounts, &p) {
        out.push_str(&format!("read_only {}\n", u8::from(ro)));
    }
    Ok(out)
}

/// 파일시스템 자체가 읽기 전용인지. 에이전트의 연결은 늘 읽기 전용이라 마운트 옵션이 아닌 슈퍼블록 옵션(` - ` 뒤 셋째 칸)을 본다.
fn read_only(mountinfo: &str, path: &Path) -> Option<bool> {
    let mut best: Option<(usize, bool)> = None;
    for l in mountinfo.lines() {
        let Some((mount, fs)) = l.split_once(" - ") else {
            continue;
        };
        let (Some(at), Some(options)) = (mount.split(' ').nth(4), fs.split(' ').nth(2)) else {
            continue;
        };
        if path.starts_with(at) && best.is_none_or(|(len, _)| at.len() >= len) {
            // 최근 커널의 ext4 는 오류 뒤 ro 대신 emergency_ro 로 표시한다
            let ro = options.split(',').any(|o| o == "ro" || o == "emergency_ro");
            best = Some((at.len(), ro));
        }
    }
    best.map(|(_, ro)| ro)
}

// ── 노드 안 /metrics ────────────────────────────────────────────────────────

/// 이 노드의 `/metrics` 주소인지 — 다른 서버나 다른 경로로 요청을 보내는 통로가 되지 않게 한다.
fn check_url(url: &str, host_ip: &str) -> Result<(), String> {
    let refuse = || Err("이 노드의 http://…:포트/metrics 만 읽습니다".to_string());
    let Some((authority, path)) = url.strip_prefix("http://").and_then(|r| r.split_once('/'))
    else {
        return refuse();
    };
    let Some((host, port)) = authority.rsplit_once(':') else {
        return refuse();
    };
    let local =
        matches!(host, "127.0.0.1" | "localhost") || (!host_ip.is_empty() && host == host_ip);
    let plain = |c: char| c.is_ascii_alphanumeric() || "_./-".contains(c);
    if !local
        || port.parse::<u16>().is_err()
        || !(path == "metrics" || path.ends_with("/metrics"))
        || !path.chars().all(plain)
        || path.split('/').any(|p| p == "..")
    {
        return refuse();
    }
    Ok(())
}

/// 첫 줄은 응답 여부(`up 1`·`up 0`). 연결되지 않으면 까닭을 `error` 줄로 붙인다 — 원래 없는 노드인지 끊긴 것인지는 서버가 가린다.
fn scrape(url: &str, lines: &[String], host_ip: &str) -> Result<String, String> {
    let url = url.replace("{host_ip}", host_ip);
    check_url(&url, host_ip)?;
    let agent = ureq::AgentBuilder::new()
        .timeout(HTTP_TIMEOUT)
        .redirects(0)
        .build();
    let resp = match agent.get(&url).call() {
        Ok(r) if r.status() == 200 => r,
        Ok(r) => return Err(format!("응답 HTTP {}", r.status())),
        Err(ureq::Error::Status(code, _)) => return Err(format!("응답 HTTP {code}")),
        Err(ureq::Error::Transport(t)) => return Ok(format!("up 0\nerror {t}\n")),
    };
    let mut out = String::from("up 1\n");
    for l in BufReader::new(resp.into_reader().take(HTTP_BODY_MAX)).lines() {
        let l = l.map_err(|e| format!("응답을 끝까지 읽지 못했습니다: {}", io_reason(&e)))?;
        if l.starts_with('#') || (!lines.is_empty() && !lines.iter().any(|p| line_matches(&l, p))) {
            continue;
        }
        if out.len() + l.len() + 1 > RAW_MAX {
            break;
        }
        out.push_str(&l);
        out.push('\n');
    }
    Ok(out)
}

// ── 이름 해석 · 시각 · 자신 ─────────────────────────────────────────────────

fn resolve(name: &str) -> Result<String, String> {
    let host = name.to_string();
    let (tx, rx) = mpsc::channel();
    let started = Instant::now();
    // 해석기는 중간에 멈출 수 없다 — 별도 스레드에서 돌리고 여기서는 시간만 끊는다.
    std::thread::spawn(move || {
        let _ = tx.send(
            (host.as_str(), 0u16)
                .to_socket_addrs()
                .map(|a| a.count())
                .map_err(|e| e.to_string()),
        );
    });
    let n = rx
        .recv_timeout(DNS_TIMEOUT)
        .map_err(|_| format!("{}초 안에 응답이 없습니다", DNS_TIMEOUT.as_secs()))?
        .map_err(|e| format!("해석 실패: {e}"))?;
    let ms = started.elapsed().as_secs_f64() * 1000.0;
    Ok(format!("millis {ms:.3}\naddresses {n}\n"))
}

fn cpu_count() -> i64 {
    // SAFETY: 인자가 상수인 조회 호출이다.
    unsafe { libc::sysconf(libc::_SC_NPROCESSORS_ONLN) as i64 }
}

fn boot_seconds() -> f64 {
    // SAFETY: ts 는 clock_gettime 이 채우는 구조체다.
    let ts = unsafe {
        let mut ts: libc::timespec = std::mem::zeroed();
        libc::clock_gettime(libc::CLOCK_BOOTTIME, &mut ts);
        ts
    };
    ts.tv_sec as f64 + ts.tv_nsec as f64 / 1e9
}

fn line(out: &mut String, name: &str, v: Option<f64>) {
    if let Some(v) = v {
        out.push_str(&format!("{name} {v:.3}\n"));
    }
}

fn clock(stats: &SendStats) -> String {
    let mut out = String::new();
    line(&mut out, "server_offset_ms", stats.offset_ms);
    line(&mut out, "server_latency_ms", stats.latency_ms);
    // SAFETY: modes = 0 이면 읽기만 한다(권한 불필요).
    let (state, tx) = unsafe {
        let mut tx: libc::timex = std::mem::zeroed();
        (libc::adjtimex(&mut tx), tx)
    };
    if state >= 0 {
        let synced = tx.status & libc::STA_UNSYNC == 0;
        out.push_str(&format!("kernel_synced {}\n", u8::from(synced)));
        out.push_str(&format!("kernel_max_error_us {}\n", tx.maxerror));
    }
    out
}

fn agent_self(stats: &SendStats) -> Result<String, String> {
    let stat = fs::read_to_string("/proc/self/stat").map_err(|e| io_reason(&e))?;
    // 두 번째 칸(프로그램 이름)에 공백이 있을 수 있어 닫는 괄호 뒤부터 센다 — 첫 칸이 state(3번)다.
    let rest: Vec<&str> = stat
        .rsplit(')')
        .next()
        .unwrap_or("")
        .split_whitespace()
        .collect();
    let field = |n: usize| {
        rest.get(n - 3)
            .and_then(|v| v.parse::<u64>().ok())
            .unwrap_or(0)
    };
    // SAFETY: 인자가 상수인 조회 호출 두 건과, getrlimit 이 채우는 구조체다.
    let (page, hz, fd_max) = unsafe {
        let mut rl: libc::rlimit = std::mem::zeroed();
        libc::getrlimit(libc::RLIMIT_NOFILE, &mut rl);
        (
            libc::sysconf(libc::_SC_PAGESIZE) as u64,
            libc::sysconf(libc::_SC_CLK_TCK) as f64,
            rl.rlim_cur,
        )
    };
    let fds = fs::read_dir("/proc/self/fd").map_or(0, |d| d.count().saturating_sub(1));
    let mut out = format!(
        "cpu_user_seconds {:.2}\ncpu_system_seconds {:.2}\nmemory_bytes {}\nvirtual_memory_bytes {}\nfd_open {fds}\nfd_max {fd_max}\nsent_bytes {}\nsent_ok {}\nsent_failed {}\n",
        field(14) as f64 / hz,
        field(15) as f64 / hz,
        field(24) * page,
        field(23),
        stats.bytes,
        stats.ok,
        stats.failed,
    );
    line(&mut out, "last_send_ms", stats.duration_ms);
    line(&mut out, "last_latency_ms", stats.latency_ms);
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn src(kind: &str, targets: &[&str], lines: &[&str]) -> Source {
        Source {
            key: "k".into(),
            rev: "r1".into(),
            kind: kind.into(),
            targets: targets.iter().map(|s| s.to_string()).collect(),
            lines: lines.iter().map(|s| s.to_string()).collect(),
        }
    }

    fn run(s: Source, root: &Path, host_root: &Path) -> Value {
        let stats = SendStats::default();
        let env = Env {
            root,
            host_root,
            proc_sys: &root.join("proc/sys"),
            node: "localhost",
            host_ip: "127.0.0.2",
            kube: &kube::Reader::new("n", None, String::new(), Path::new("/none")),
            stats: &stats,
        };
        collect(&[s], &env)["sources"]["k"].clone()
    }

    #[test]
    fn path_rules() {
        for ok in [
            "/proc/meminfo",
            "/proc/net/snmp",
            "/proc/self/stat",
            "/proc/1/net/dev",
            "/sys/class/net/*/speed",
        ] {
            assert!(check_path(ok).is_ok(), "{ok}");
        }
        for bad in [
            "/etc/shadow",
            "/proc/../etc/passwd",
            "/proc/self/environ",
            "/proc/1/root/etc/shadow",
            "/proc/*/environ",
            "/proc/[0-9]*/cmdline",
            "/proc/kmsg",
            "/sys/kernel/debug/tracing/trace_pipe",
            "/procfoo",
        ] {
            assert!(check_path(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn file_lines_glob_and_symlink_escape() {
        let root = std::env::temp_dir().join(format!("pep-agent-metrics-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        for d in [
            "proc/sys/vm",
            "sys/class/net/eth0",
            "sys/class/net/eth1",
            "etc",
        ] {
            fs::create_dir_all(root.join(d)).unwrap();
        }
        fs::write(root.join("proc/stat"), "cpu  1 2\ncpu0 1 2\nintr 9\n").unwrap();
        fs::write(root.join("proc/sys/vm/dirty_ratio"), "20\n").unwrap();
        fs::write(root.join("sys/class/net/eth0/speed"), "100\n").unwrap();
        fs::write(root.join("sys/class/net/eth1/speed"), "200\n").unwrap();
        fs::write(root.join("etc/secret"), "x\n").unwrap();
        std::os::unix::fs::symlink(root.join("etc/secret"), root.join("proc/leak")).unwrap();

        let r = run(src("file", &["/proc/stat"], &["cpu "]), &root, &root);
        assert_eq!(r["rev"], "r1");
        assert_eq!(r["items"][0]["raw"], "cpu  1 2\n");
        let r = run(src("file", &["/sys/class/net/*/speed"], &[]), &root, &root);
        assert_eq!(r["items"][1]["target"], "/sys/class/net/eth1/speed");
        assert_eq!(r["items"][1]["raw"], "200\n");
        fs::create_dir_all(root.join("proc/net")).unwrap();
        fs::write(
            root.join("proc/net/dev"),
            "Inter-| Receive\n  eth0: 1 2\n    lo: 3 4\nens192: 5 6\n",
        )
        .unwrap();
        let r = run(
            src("file", &["/proc/net/dev"], &[" *eth", " *en"]),
            &root,
            &root,
        );
        assert_eq!(r["items"][0]["raw"], "  eth0: 1 2\nens192: 5 6\n");
        // 여러 경로 가운데 맞는 것만 — 하나도 없을 때만 오류다
        let r = run(
            src(
                "file",
                &["/sys/class/net/bond*/speed", "/sys/class/net/eth*/speed"],
                &[],
            ),
            &root,
            &root,
        );
        assert_eq!(r["items"].as_array().unwrap().len(), 2);
        let r = run(src("file", &["/proc/net/bonding/*"], &[]), &root, &root);
        assert_eq!(r["items"][0]["error"], "맞는 파일이 없습니다");
        let r = run(src("file", &["/proc/leak"], &[]), &root, &root);
        assert!(r["items"][0].get("raw").is_none());
        let r = run(
            src("sysctl", &["vm.dirty_ratio", "vm.none"], &[]),
            &root,
            &root,
        );
        assert_eq!(r["items"][0]["raw"], "vm.dirty_ratio = 20\n");
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn read_only_uses_superblock_options() {
        let info = "1 0 8:1 / / rw,relatime - overlay overlay rw\n\
                    2 1 8:2 / /host/data ro,relatime shared:1 - ext4 /dev/sdb rw\n\
                    3 1 8:3 / /host/data/bad ro - ext4 /dev/sdc ro,errors=remount-ro\n\
                    4 1 8:4 / /host/new ro - ext4 /dev/sdd rw,emergency_ro\n";
        let ro = |p: &str| read_only(info, Path::new(p));
        assert_eq!(ro("/host/data"), Some(false));
        assert_eq!(ro("/host/data/bad/x"), Some(true));
        assert_eq!(ro("/host/database"), Some(false));
        assert_eq!(ro("/host/new"), Some(true));
        assert_eq!(read_only("", Path::new("/")), None);
    }

    #[test]
    fn builtin_readers() {
        let slash = Path::new("/");
        let r = run(src("statfs", &["/"], &[]), slash, slash);
        assert!(r["items"][0]["raw"].as_str().unwrap().contains("\nblocks "));
        let r = run(src("statfs", &["/"], &[]), slash, Path::new("/no-such"));
        assert!(r["items"][0]["error"]
            .as_str()
            .unwrap()
            .contains("매니페스트"));
        let r = run(src("self", &[], &[]), slash, slash);
        let raw = r["items"][0]["raw"].as_str().unwrap();
        assert!(raw.contains("memory_bytes ") && !raw.contains("memory_bytes 0\n"));
        let r = run(src("dns", &["{node}"], &[]), slash, slash);
        assert!(r["items"][0]["raw"]
            .as_str()
            .unwrap()
            .starts_with("millis "));
        let r = run(src("shell", &["id"], &[]), slash, slash);
        assert!(r["items"][0].get("error").is_some());
    }

    #[test]
    fn url_rules() {
        for ok in [
            "http://127.0.0.1:2381/metrics",
            "http://localhost:9100/v1/sys/metrics",
            "http://10.0.0.5:2381/metrics",
        ] {
            assert!(check_url(ok, "10.0.0.5").is_ok(), "{ok}");
        }
        for bad in [
            "https://127.0.0.1:2379/metrics",
            "http://10.0.0.6:2381/metrics",
            "http://127.0.0.1/metrics",
            "http://127.0.0.1:2381/debug/pprof",
            "http://127.0.0.1:2381/x?/metrics",
            "http://127.0.0.1:2381/../metrics",
            "http://127.0.0.1:1@evil.example:80/metrics",
            "http://:2381/metrics",
        ] {
            assert!(check_url(bad, "10.0.0.5").is_err(), "{bad}");
        }
        assert!(check_url("http://:2381/metrics", "").is_err());
    }

    #[test]
    fn http_filters_lines_and_reports_unreachable() {
        use std::io::Write;
        let server = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/metrics", server.local_addr().unwrap());
        let slash = Path::new("/");
        let read =
            |lines: &[&str]| run(src("http", &[&url], lines), slash, slash)["items"][0].clone();
        let serve = std::thread::spawn(move || {
            for head in [
                "200 OK",
                "302 Found\r\nLocation: http://example.com/metrics",
            ] {
                let (mut c, _) = server.accept().unwrap();
                let _ = c.read(&mut [0u8; 1024]);
                let body = "# HELP a_total x\na_total 1\nab 2\nb{le=\"0.1\"} 3\n";
                let len = body.len();
                write!(
                    c,
                    "HTTP/1.1 {head}\r\nContent-Length: {len}\r\nConnection: close\r\n\r\n{body}"
                )
                .unwrap();
            }
        });
        assert_eq!(
            read(&["a_", "b"])["raw"],
            "up 1\na_total 1\nb{le=\"0.1\"} 3\n"
        );
        assert_eq!(read(&[])["error"], "응답 HTTP 302");
        serve.join().unwrap();
        assert!(read(&[])["raw"]
            .as_str()
            .unwrap()
            .starts_with("up 0\nerror "));
    }

    #[test]
    fn slow_reads_do_not_shift_the_time_base() {
        let server = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/metrics", server.local_addr().unwrap());
        let serve = std::thread::spawn(move || {
            let _held = server.accept().unwrap();
            std::thread::sleep(Duration::from_millis(500));
        });
        let mut uptime = src("file", &["/proc/uptime"], &[]);
        uptime.key = "uptime".into();
        let slash = Path::new("/");
        let env = Env {
            root: slash,
            host_root: slash,
            proc_sys: slash,
            node: "n",
            host_ip: "",
            kube: &kube::Reader::new("n", None, String::new(), Path::new("/none")),
            stats: &SendStats::default(),
        };
        let r = collect(&[src("http", &[&url], &[]), uptime], &env);
        serve.join().unwrap();
        let boot = r["boot_sec"].as_f64().unwrap();
        assert!(boot_seconds() - boot >= 0.5);
        let raw = r["sources"]["uptime"]["items"][0]["raw"].as_str().unwrap();
        let read_at: f64 = raw.split(' ').next().unwrap().parse().unwrap();
        assert!((read_at - boot).abs() < 0.2, "{read_at} {boot}");
    }

    #[test]
    fn clock_offset_removes_server_time_and_round_trip() {
        let mut s = SendStats::default();
        // 노드가 2초 빠르다: 보냄 102.0 → 서버 100.05 수신, 100.15 응답 → 노드 102.2 수신
        let resp = json!({"server_received": 100.05, "server_sent": 100.15});
        s.succeed(10, 102.0, 102.2, Duration::from_millis(200), &resp);
        assert!((s.offset_ms.unwrap() - 2000.0).abs() < 0.01);
        assert!((s.latency_ms.unwrap() - 100.0).abs() < 0.01);
    }
}
