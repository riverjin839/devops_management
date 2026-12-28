//! 콜백이 흘린 표식 줄을 세부 단계·호스트별 결과로 모은다. 세부 단계 = Ansible 플레이 1개.

use std::collections::BTreeMap;
use std::time::Instant;

use serde::{Deserialize, Serialize};

use crate::now;

pub const MARK: &str = "\x1ePEP ";

#[derive(Deserialize)]
struct Event {
    e: String,
    #[serde(default)]
    n: String,
    #[serde(default)]
    h: String,
    #[serde(default)]
    s: String,
    #[serde(default)]
    m: String,
}

#[derive(Serialize, Clone)]
pub struct Step {
    pub no: u32,
    pub title: String,
    pub hosts: Vec<String>,
    pub status: &'static str,
    pub started_at: String,
    pub seconds: f64,
    pub tasks: u32,
    pub task: String,
    #[serde(skip)]
    clock: Option<Instant>,
}

#[derive(Serialize, Clone, Default)]
pub struct Host {
    pub host: String,
    pub ok: u32,
    pub changed: u32,
    pub failed: u32,
    pub unreachable: u32,
}

#[derive(Serialize, Clone)]
pub struct Issue {
    pub host: String,
    pub step: u32,
    pub task: String,
    pub message: String,
}

#[derive(Default)]
pub struct State {
    pub steps: Vec<Step>,
    pub hosts: BTreeMap<String, Host>,
    pub issue: Option<Issue>,
    /// 마지막 보고 뒤 바뀐 단계의 앞쪽 번호 — 그 앞은 다시 보내지 않는다
    pub dirty_from: usize,
    pub changed: bool,
    step_failed: bool,
}

const MAX_HOSTS_SHOWN: usize = 20;

fn cut(text: &str, max: usize) -> String {
    text.chars().take(max).collect()
}

impl State {
    pub fn step_no(&self) -> u32 {
        self.steps.len().max(1) as u32
    }

    pub fn begin(&mut self, title: &str) {
        self.close();
        self.steps.push(Step {
            no: self.steps.len() as u32 + 1,
            title: cut(title, 300),
            hosts: vec![],
            status: "running",
            started_at: now(),
            seconds: 0.0,
            tasks: 0,
            task: String::new(),
            clock: Some(Instant::now()),
        });
        self.changed = true;
    }

    pub fn close(&mut self) {
        let failed = std::mem::take(&mut self.step_failed);
        if let Some(s) = self.steps.last_mut() {
            if s.status == "running" {
                s.seconds = s.clock.map_or(0.0, |c| c.elapsed().as_secs_f64());
                s.status = if failed { "failed" } else { "done" };
                self.changed = true;
            }
        }
    }

    /// 표식 줄 하나를 반영한다. 새 플레이가 시작됐으면 참 — 그 앞 단계의 로그를 보낼 때다.
    pub fn event(&mut self, json: &str, mask: impl Fn(&str) -> String) -> bool {
        let Ok(ev) = serde_json::from_str::<Event>(json) else {
            return false;
        };
        match ev.e.as_str() {
            "play" => {
                self.begin(if ev.n.is_empty() {
                    "(이름 없음)"
                } else {
                    &ev.n
                });
                return true;
            }
            "task" => {
                if let Some(s) = self.steps.last_mut() {
                    s.tasks += 1;
                    s.task = cut(&ev.n, 300);
                    s.seconds = s.clock.map_or(0.0, |c| c.elapsed().as_secs_f64());
                    self.changed = true;
                }
            }
            "host" => {
                let h = self.hosts.entry(ev.h.clone()).or_insert_with(|| Host {
                    host: ev.h.clone(),
                    ..Default::default()
                });
                match ev.s.as_str() {
                    "ok" | "ignored" => h.ok += 1,
                    "changed" => {
                        h.ok += 1;
                        h.changed += 1;
                    }
                    "failed" => h.failed += 1,
                    "unreachable" => h.unreachable += 1,
                    _ => return false,
                }
                self.changed = true;
                let bad = matches!(ev.s.as_str(), "failed" | "unreachable");
                self.step_failed |= bad;
                let no = self.step_no();
                if let Some(s) = self.steps.last_mut() {
                    if s.hosts.len() < MAX_HOSTS_SHOWN && !s.hosts.contains(&ev.h) {
                        s.hosts.push(ev.h.clone());
                    }
                    if bad && self.issue.is_none() {
                        self.issue = Some(Issue {
                            host: ev.h,
                            step: no,
                            task: s.task.clone(),
                            message: cut(&mask(&ev.m), 4000),
                        });
                    }
                }
            }
            _ => {}
        }
        false
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn plays_become_steps_and_first_failure_is_kept() {
        let mut s = State::default();
        let id = |t: &str| t.to_string();
        assert!(s.event(r#"{"e":"play","n":"Install etcd"}"#, id));
        s.event(r#"{"e":"task","n":"copy"}"#, id);
        s.event(r#"{"e":"host","h":"m1","s":"changed"}"#, id);
        s.event(r#"{"e":"host","h":"m1","s":"skipped"}"#, id);
        s.event(r#"{"e":"host","h":"m2","s":"ignored","m":"x"}"#, id);
        s.event(r#"{"e":"play","n":"Apps"}"#, id);
        s.event(r#"{"e":"task","n":"wait"}"#, id);
        s.event(r#"{"e":"host","h":"m1","s":"failed","m":"boom"}"#, id);
        s.event(r#"{"e":"host","h":"m2","s":"unreachable","m":"late"}"#, id);
        s.close();
        assert_eq!(
            s.steps.iter().map(|x| (x.no, x.status)).collect::<Vec<_>>(),
            [(1, "done"), (2, "failed")]
        );
        assert_eq!(
            (
                s.hosts["m1"].ok,
                s.hosts["m1"].changed,
                s.hosts["m1"].failed,
                s.hosts["m2"].unreachable
            ),
            (1, 1, 1, 1)
        );
        let i = s.issue.unwrap();
        assert_eq!(
            (i.host.as_str(), i.step, i.task.as_str(), i.message.as_str()),
            ("m1", 2, "wait", "boom")
        );
        assert!(!State::default().event("not json", id));
    }
}
