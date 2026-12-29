//! K8S 구축 보고기 — Kubespray 이미지 안에서 ansible-playbook 을 실행하고, 바뀐 상태와 끝난 단계의 로그만 PEP 로 보낸다.
//!
//! `install <경로>` : 초기 컨테이너가 자기 자신을 그 경로로 복사한다.
//! `run <plan.json>` : 구성을 풀고 명령을 차례로 실행한다. 종료 코드는 마지막 명령의 것이다.
//! `probe <plan.json>` : 서버 포트에 접속해 보고 결과만 보낸다(준비 확인, 노드 접속 확인).
//!
//! PEP 가 내려가 있어도 실행은 계속한다. 로그는 디스크에 두었다가 다시 붙으면 이어 보낸다.

mod client;
mod logs;
mod mask;
mod probe;
mod state;

use std::io::{BufRead, BufReader, Write};
use std::os::unix::process::{CommandExt, ExitStatusExt};
use std::process::{Command, ExitCode, Stdio};
use std::sync::atomic::{AtomicI32, Ordering};
use std::sync::mpsc::{channel, RecvTimeoutError, Sender};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::Deserialize;
use serde_json::json;

use client::{Client, Failure};
use logs::Logs;
use mask::Mask;
use state::{State, MARK};

/// 바뀐 것이 있을 때 보고 간격, 바뀐 것이 없어도 살아 있음을 알리는 간격, 끝난 뒤 다시 보내 보는 시간
const EVERY: Duration = Duration::from_secs(3);
const HEARTBEAT: Duration = Duration::from_secs(20);
const LAST_TRY: Duration = Duration::from_secs(1800);

#[derive(Deserialize)]
struct Plan {
    report_url: String,
    token_file: String,
    archive: String,
    config_dir: String,
    log_dir: String,
    cwd: String,
    kubeconfig: Option<String>,
    ca_cert: Option<String>,
    secret_files: Vec<String>,
    commands: Vec<Vec<String>>,
}

static CHILD: AtomicI32 = AtomicI32::new(0);

/// 중지(SIGTERM) — 1번 프로세스라 직접 받아 ansible 과 그 ssh 까지 끝낸다.
extern "C" fn on_term(_sig: libc::c_int) {
    let pid = CHILD.load(Ordering::SeqCst);
    unsafe {
        if pid > 0 {
            libc::kill(-pid, libc::SIGTERM);
        } else {
            libc::_exit(143);
        }
    }
}

pub fn now() -> String {
    let t = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs() as i64;
    let (days, s) = (t.div_euclid(86400), t.rem_euclid(86400));
    // 1970-01-01 부터의 날 수 → 연월일(Howard Hinnant, civil_from_days)
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let (d, m) = (
        doy - (153 * mp + 2) / 5 + 1,
        if mp < 10 { mp + 3 } else { mp - 9 },
    );
    let y = yoe + era * 400 + i64::from(m <= 2);
    format!(
        "{y:04}-{m:02}-{d:02}T{:02}:{:02}:{:02}Z",
        s / 3600,
        s / 60 % 60,
        s % 60
    )
}

fn pump(from: impl std::io::Read + Send + 'static, to: Sender<String>) {
    thread::spawn(move || {
        let mut r = BufReader::new(from);
        let mut buf = Vec::new();
        while matches!(r.read_until(b'\n', &mut buf), Ok(n) if n > 0) {
            if to
                .send(
                    String::from_utf8_lossy(&buf)
                        .trim_end_matches(['\n', '\r'])
                        .to_string(),
                )
                .is_err()
            {
                return;
            }
            buf.clear();
        }
    });
}

struct Reporter {
    client: Client,
    state: State,
    logs: Logs,
    mask: Mask,
    seq: u64,
    watch: bool,
    /// PEP 가 이 작업의 보고를 더 받지 않는다(중지됐거나 토큰이 끝남)
    refused: bool,
    last: Instant,
}

impl Reporter {
    fn line(&mut self, raw: &str) {
        let (text, event) = match raw.find(MARK) {
            Some(at) => (&raw[..at], Some(&raw[at + MARK.len()..])),
            None => (raw, None),
        };
        if event.is_none() || !text.is_empty() {
            let text = self.mask.line(text);
            println!("{text}");
            // 첫 플레이 전의 출력(인벤토리 경고 등)도 1번 단계에 남긴다
            if self.state.steps.is_empty() && !text.trim().is_empty() {
                self.state.begin("준비");
            }
            if let Err(e) = self.logs.write(self.state.step_no(), &text) {
                eprintln!("보고기: 로그를 쓸 수 없음 — {e}");
            }
        }
        if let Some(json) = event {
            let hide = |t: &str| {
                let mut m = self.mask.fresh();
                t.lines().map(|l| m.line(l)).collect::<Vec<_>>().join("\n")
            };
            self.state.event(json, hide);
        }
    }

    fn send(&mut self, phase: &str, error: Option<&str>) -> bool {
        self.last = Instant::now();
        if self.refused {
            return true;
        }
        self.seq += 1;
        let s = &mut self.state;
        let from = s.dirty_from.min(s.steps.len());
        let body = json!({"seq": self.seq, "phase": phase, "steps": &s.steps[from..], "hosts": s.hosts.values().collect::<Vec<_>>(), "issue": s.issue, "error": error});
        match self.client.report(&body) {
            Ok(watch) => {
                self.watch = watch;
                s.changed = false;
                s.dirty_from = s.steps.len().saturating_sub(1);
                true
            }
            Err(e) => self.failed("상태", e),
        }
    }

    /// 다시 보낼 것이 없으면 참
    fn failed(&mut self, what: &str, e: Failure) -> bool {
        match e {
            Failure::Refused(why) => {
                eprintln!("보고기: PEP 가 {what} 보고를 거절함 — {why}");
                self.refused = true;
                true
            }
            Failure::Retry(why) => {
                eprintln!("보고기: {what} 보고 실패, 다시 보냄 — {why}");
                false
            }
        }
    }

    fn send_logs(&mut self, running: bool) -> bool {
        if self.refused {
            return true;
        }
        let current = running.then(|| self.state.step_no());
        match self
            .logs
            .send(&self.client, current, self.watch || !running)
        {
            Ok(()) => true,
            Err(e) => self.failed("로그", e),
        }
    }

    fn tick(&mut self) {
        let since = self.last.elapsed();
        if since >= HEARTBEAT || (since >= EVERY && (self.state.changed || self.watch)) {
            self.send("running", None);
            self.send_logs(true);
        }
    }

    fn run(&mut self, argv: &[String], cwd: &str) -> Result<i32, String> {
        let mut cmd = Command::new(&argv[0]);
        cmd.args(&argv[1..])
            .current_dir(cwd)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .process_group(0);
        let mut child = cmd
            .spawn()
            .map_err(|e| format!("{} 을(를) 실행할 수 없음 — {e}", argv[0]))?;
        CHILD.store(child.id() as i32, Ordering::SeqCst);
        let (tx, rx) = channel();
        pump(child.stdout.take().unwrap(), tx.clone());
        pump(child.stderr.take().unwrap(), tx);
        let mut gone: Option<Instant> = None;
        loop {
            match rx.recv_timeout(Duration::from_secs(1)) {
                Ok(l) => self.line(&l),
                Err(RecvTimeoutError::Disconnected) => break,
                Err(RecvTimeoutError::Timeout) => {}
            }
            // 연결을 유지하는 ssh(ControlPersist)가 출력을 물고 남을 수 있어, 명령이 끝나면 오래 기다리지 않는다
            if gone.is_none() && matches!(child.try_wait(), Ok(Some(_))) {
                gone = Some(Instant::now());
            }
            if gone.is_some_and(|g| g.elapsed() > Duration::from_secs(5)) {
                break;
            }
            self.tick();
        }
        let status = child.wait().map_err(|e| e.to_string())?;
        CHILD.store(0, Ordering::SeqCst);
        Ok(status.code().unwrap_or(128 + status.signal().unwrap_or(0)))
    }
}

fn run(plan_path: &str) -> Result<i32, String> {
    let read = |p: &str| std::fs::read_to_string(p).map_err(|e| format!("{p}: {e}"));
    let plan: Plan =
        serde_json::from_str(&read(plan_path)?).map_err(|e| format!("{plan_path}: {e}"))?;
    let token = read(&plan.token_file)?;
    let mut secrets: Vec<String> = plan
        .secret_files
        .iter()
        .filter_map(|p| std::fs::read_to_string(p).ok())
        .map(|s| s.trim().to_string())
        .collect();
    secrets.push(token.trim().to_string());
    let mut r = Reporter {
        client: Client::new(&plan.report_url, &token, plan.ca_cert.as_deref())?,
        state: State::default(),
        logs: Logs::new((&plan.log_dir).into()).map_err(|e| e.to_string())?,
        mask: Mask::new(secrets),
        seq: 0,
        watch: false,
        refused: false,
        last: Instant::now(),
    };
    unsafe {
        libc::signal(
            libc::SIGTERM,
            on_term as extern "C" fn(libc::c_int) as libc::sighandler_t,
        )
    };
    r.send("running", None);

    let mut error = None;
    let mut code = 0;
    std::fs::create_dir_all(&plan.config_dir).map_err(|e| e.to_string())?;
    let unpack: Vec<String> = ["tar", "xzf", &plan.archive, "-C", &plan.config_dir]
        .iter()
        .map(|s| s.to_string())
        .collect();
    for argv in std::iter::once(&unpack).chain(&plan.commands) {
        match r.run(argv, &plan.cwd) {
            Ok(0) => continue,
            Ok(c) => {
                code = c;
                let first = r
                    .state
                    .issue
                    .as_ref()
                    .map(|i| format!("{} — {}", i.host, i.task));
                error = Some(
                    first.unwrap_or_else(|| {
                        let tail = r.logs.tail(r.state.step_no(), 3000);
                        tail.lines()
                            .rev()
                            .find(|l| l.contains("ERROR") || l.contains("rror:"))
                            .unwrap_or("")
                            .trim()
                            .chars()
                            .take(500)
                            .collect()
                    }) + &format!(" ({} 종료 코드 {c})", argv[0]),
                );
            }
            Err(e) => {
                code = 127;
                error = Some(e);
            }
        }
        break;
    }
    if code != 0 && r.state.steps.is_empty() {
        r.state.begin("준비");
    }
    r.state.close();
    if code != 0 {
        if let Some(s) = r.state.steps.last_mut() {
            s.status = "failed";
        }
    }
    let kubeconfig = plan
        .kubeconfig
        .as_deref()
        .filter(|_| code == 0)
        .map(std::fs::read);
    let mut pending = match kubeconfig {
        Some(Ok(text)) => Some(text),
        Some(Err(e)) => {
            eprintln!("보고기: kubeconfig 를 읽을 수 없음 — {e}");
            None
        }
        None => None,
    };
    // 로그와 kubeconfig 를 먼저, 끝났다는 보고를 마지막에 — PEP 는 끝 보고를 받으면 사후 점검을 시작한다
    let begin = Instant::now();
    let mut wait = 2;
    loop {
        let logs = r.send_logs(false);
        if let Some(text) = &pending {
            match r.client.kubeconfig(text) {
                Ok(()) => pending = None,
                Err(Failure::Refused(why)) => {
                    eprintln!("보고기: PEP 가 kubeconfig 를 받지 않음 — {why}");
                    pending = None;
                }
                Err(Failure::Retry(why)) => {
                    eprintln!("보고기: kubeconfig 전송 실패, 다시 보냄 — {why}")
                }
            }
        }
        let sent = logs
            && pending.is_none()
            && r.send(if code == 0 { "done" } else { "failed" }, error.as_deref());
        if sent || begin.elapsed() > LAST_TRY {
            return Ok(code);
        }
        thread::sleep(Duration::from_secs(wait));
        wait = (wait * 2).min(60);
    }
}

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let got = match args.iter().map(String::as_str).collect::<Vec<_>>()[..] {
        ["install", to] => std::env::current_exe()
            .and_then(|me| std::fs::copy(me, to))
            .map(|_| 0)
            .map_err(|e| format!("{to}: {e}")),
        ["run", plan] => run(plan),
        ["probe", plan] => probe::run(plan),
        _ => Err(
            "쓰는 법: pep-build-reporter install <경로> | run <plan.json> | probe <plan.json>"
                .into(),
        ),
    };
    let _ = std::io::stdout().flush();
    match got {
        Ok(code) => ExitCode::from(code.clamp(0, 255) as u8),
        Err(e) => {
            eprintln!("보고기: {e}");
            ExitCode::from(2)
        }
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn time_has_the_right_shape() {
        let t = super::now();
        assert!(
            t.len() == 20 && t.starts_with("20") && t.ends_with('Z'),
            "{t}"
        );
    }
}
