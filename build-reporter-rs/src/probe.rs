//! 확인 — 이 자리에서 서버의 포트에 접속되는지 보고, 결과를 PEP 로 보낸다. 로그인하지 않는다.

use std::net::{TcpStream, ToSocketAddrs};
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant};

use serde::Deserialize;
use serde_json::{json, Value};

use crate::client::{Client, Failure};

const CONNECT: Duration = Duration::from_secs(5);
const PARALLEL: usize = 50;
const LAST_TRY: Duration = Duration::from_secs(60);
/// 보고하지 못한 사유 — PEP 가 파드 상태에서 읽는다
const TERMINATION: &str = "/dev/termination-log";

#[derive(Deserialize)]
struct Plan {
    report_url: String,
    token_file: String,
    ca_cert: Option<String>,
    targets: Vec<String>,
}

fn connect(target: &str) -> Value {
    let got = target
        .to_socket_addrs()
        .and_then(|mut a| a.next().ok_or_else(|| std::io::ErrorKind::NotFound.into()))
        .and_then(|a| TcpStream::connect_timeout(&a, CONNECT));
    let error = got.err().map(|e| match e.kind() {
        std::io::ErrorKind::TimedOut => "응답 없음".to_string(),
        std::io::ErrorKind::ConnectionRefused => "포트가 닫혀 있음".to_string(),
        _ => e.to_string(),
    });
    json!({"address": target, "ok": error.is_none(), "error": error})
}

fn connect_all(targets: &[String]) -> Vec<Value> {
    let left = Mutex::new(targets.iter());
    let out = Mutex::new(Vec::with_capacity(targets.len()));
    thread::scope(|s| {
        for _ in 0..PARALLEL.min(targets.len()) {
            s.spawn(|| loop {
                let Some(t) = left.lock().unwrap().next() else {
                    return;
                };
                let r = connect(t);
                out.lock().unwrap().push(r);
            });
        }
    });
    out.into_inner().unwrap()
}

pub fn run(path: &str) -> Result<i32, String> {
    let read = |p: &str| std::fs::read_to_string(p).map_err(|e| format!("{p}: {e}"));
    let plan: Plan = serde_json::from_str(&read(path)?).map_err(|e| format!("{path}: {e}"))?;
    let client = Client::new(
        &plan.report_url,
        &read(&plan.token_file)?,
        plan.ca_cert.as_deref(),
    )?;
    let body = json!({"results": connect_all(&plan.targets)});
    let begin = Instant::now();
    loop {
        let why = match client.report(&body) {
            Ok(_) => return Ok(0),
            Err(Failure::Refused(why)) => why,
            Err(Failure::Retry(why)) if begin.elapsed() > LAST_TRY => why,
            Err(Failure::Retry(_)) => {
                thread::sleep(Duration::from_secs(5));
                continue;
            }
        };
        let why = format!("PEP 로 보고할 수 없음 — {why}");
        let _ = std::fs::write(TERMINATION, &why);
        return Err(why);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn open_and_closed_ports() {
        let open = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let a = open.local_addr().unwrap().to_string();
        let closed = {
            let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
            l.local_addr().unwrap().to_string()
        };
        let got = connect_all(&[a.clone(), closed.clone()]);
        let of = |t: &str| got.iter().find(|r| r["address"] == t).unwrap().clone();
        assert_eq!(of(&a)["ok"], true);
        assert_eq!(of(&closed)["error"], "포트가 닫혀 있음");
    }
}
