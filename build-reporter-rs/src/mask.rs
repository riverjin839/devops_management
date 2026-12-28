//! 로그를 내보내기 전에 비밀값을 지운다 — 접속 비밀번호, 개인 키 블록, `password: 값` 모양.

const HIDE: &str = "(가림)";
const KEYS: [&str; 9] = [
    "password",
    "passwd",
    "secret",
    "token",
    "private_key",
    "api_key",
    "access_key",
    "encryption_key",
    "certificate_key",
];
// 비밀값이 아니라 이름·위치를 가리키는 말
const NAMES: [&str; 8] = [
    "_name", "_path", "_file", "_dir", "_ttl", "_enabled", "_mode", "_type",
];

pub struct Mask {
    values: Vec<String>,
    in_key: bool,
}

impl Mask {
    pub fn new(values: Vec<String>) -> Self {
        Mask {
            values: values.into_iter().filter(|v| v.len() >= 4).collect(),
            in_key: false,
        }
    }

    /// 같은 값을 지우되 키 블록 상태는 나누지 않는다
    pub fn fresh(&self) -> Mask {
        Mask {
            values: self.values.clone(),
            in_key: false,
        }
    }

    pub fn line(&mut self, line: &str) -> String {
        if self.in_key {
            self.in_key = !line.contains("-----END ");
            return HIDE.into();
        }
        if let Some(at) = line.find("-----BEGIN ") {
            if line[at..].contains("PRIVATE KEY") {
                self.in_key = !line[at..].contains("-----END ");
                return format!("{}{HIDE}", &line[..at]);
            }
        }
        let mut out = line.to_string();
        for v in &self.values {
            out = out.replace(v.as_str(), HIDE);
        }
        fields(&out)
    }
}

/// `이름: 값`, `"이름": "값"`, `이름=값`, `--이름 값` 에서 이름이 비밀값이면 값을 지운다.
fn fields(line: &str) -> String {
    let low = line.to_ascii_lowercase();
    if low.len() != line.len() || !KEYS.iter().any(|k| low.contains(k)) {
        return line.to_string();
    }
    let b = low.as_bytes();
    let word = |c: u8| c.is_ascii_alphanumeric() || c == b'_' || c == b'-';
    let (mut out, mut from, mut i) = (String::new(), 0, 0);
    while i < b.len() {
        if !word(b[i]) {
            i += 1;
            continue;
        }
        let start = i;
        while i < b.len() && word(b[i]) {
            i += 1;
        }
        let name = low[start..i].replace('-', "_");
        if !KEYS.iter().any(|k| name.contains(k)) || NAMES.iter().any(|n| name.ends_with(n)) {
            continue;
        }
        let mut j = i;
        while j < b.len() && matches!(b[j], b'"' | b'\'' | b'\\') {
            j += 1;
        }
        let flag = low[start..i].starts_with("--") && j < b.len() && b[j] == b' ';
        if !flag && !(j < b.len() && matches!(b[j], b':' | b'=')) {
            continue;
        }
        j += 1;
        while j < b.len() && matches!(b[j], b' ' | b'"' | b'\'' | b'\\') {
            j += 1;
        }
        let value = j;
        while j < b.len() && !matches!(b[j], b' ' | b'"' | b'\'' | b',' | b'}' | b']' | b'\\') {
            j += 1;
        }
        if j == value
            || matches!(
                &low[value..j],
                "true" | "false" | "null" | "none" | "{" | "["
            )
        {
            i = j.max(i);
            continue;
        }
        out.push_str(&line[from..value]);
        out.push_str(HIDE);
        from = j;
        i = j;
    }
    out.push_str(&line[from..]);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hides_known_and_named_secrets() {
        let mut m = Mask::new(vec!["hunter2!".into(), "ab".into()]);
        assert_eq!(m.line("ssh hunter2! ok"), "ssh (가림) ok");
        assert_eq!(
            m.line(r#"{"registry_password": "abc", "user": "x"}"#),
            r#"{"registry_password": "(가림)", "user": "x"}"#
        );
        assert_eq!(
            m.line("kubeadm join --token abc.def --certificate-key 0011 1.2.3.4"),
            "kubeadm join --token (가림) --certificate-key (가림) 1.2.3.4"
        );
        assert_eq!(
            m.line("bootstrap_token=q1 z=2"),
            "bootstrap_token=(가림) z=2"
        );
        for same in [
            "secret_name: web",
            "TASK [kubernetes/tokens : Copy the token]",
            "token: null",
            "ok: [w1]",
        ] {
            assert_eq!(m.line(same), same);
        }
    }

    #[test]
    fn hides_key_blocks() {
        let mut m = Mask::new(vec![]);
        let got: Vec<String> = [
            "a: -----BEGIN RSA PRIVATE KEY-----",
            "MIIE",
            "-----END RSA PRIVATE KEY-----",
            "next",
        ]
        .iter()
        .map(|l| m.line(l))
        .collect();
        assert_eq!(got, ["a: (가림)", "(가림)", "(가림)", "next"]);
    }
}
