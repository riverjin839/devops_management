//! PEP 로 보내기 — 상태, 단계 로그, kubeconfig. 실패는 부르는 쪽이 다음 차례에 다시 보낸다.

use std::io::Write;
use std::sync::Arc;
use std::time::Duration;

use flate2::{write::GzEncoder, Compression};

pub struct Client {
    agent: ureq::Agent,
    url: String,
    auth: String,
}

pub enum Failure {
    /// 다시 보내도 같은 답 — 토큰이 끝났거나 형식 오류
    Refused(String),
    Retry(String),
}

impl Client {
    pub fn new(url: &str, token: &str, ca_pem: Option<&str>) -> Result<Self, String> {
        let mut roots = rustls::RootCertStore {
            roots: webpki_roots::TLS_SERVER_ROOTS.to_vec(),
        };
        if let Some(pem) = ca_pem {
            for cert in rustls_pemfile::certs(&mut pem.as_bytes()) {
                roots
                    .add(cert.map_err(|e| e.to_string())?)
                    .map_err(|e| e.to_string())?;
            }
        }
        // 대체로 권하는 aws-lc 는 C 빌드가 필요해 정적 이미지가 커진다. PEP 로 보내는 통신이라 양자내성은 필요 없다.
        #[allow(deprecated)]
        let provider = Arc::new(rustls::crypto::ring::default_provider());
        let tls = rustls::ClientConfig::builder_with_provider(provider)
            .with_safe_default_protocol_versions()
            .map_err(|e| e.to_string())?
            .with_root_certificates(roots)
            .with_no_client_auth();
        let agent = ureq::AgentBuilder::new()
            .timeout_connect(Duration::from_secs(5))
            .timeout(Duration::from_secs(30))
            .redirects(0)
            .tls_config(Arc::new(tls))
            .build();
        Ok(Client {
            agent,
            url: url.into(),
            auth: format!("Bearer {}", token.trim()),
        })
    }

    fn post(&self, path: &str, kind: &str, body: &[u8]) -> Result<serde_json::Value, Failure> {
        match self
            .agent
            .post(&format!("{}{path}", self.url))
            .set("Authorization", &self.auth)
            .set("Content-Type", kind)
            .send_bytes(body)
        {
            Ok(r) if r.status() < 300 => Ok(r
                .into_string()
                .ok()
                .and_then(|t| serde_json::from_str(&t).ok())
                .unwrap_or(serde_json::Value::Null)),
            Ok(r) => Err(Failure::Refused(format!("HTTP {}", r.status()))),
            Err(ureq::Error::Status(code, r)) => {
                let why = format!(
                    "HTTP {code} {}",
                    r.into_string()
                        .unwrap_or_default()
                        .chars()
                        .take(300)
                        .collect::<String>()
                );
                Err(if code < 500 && code != 429 && code != 408 {
                    Failure::Refused(why)
                } else {
                    Failure::Retry(why)
                })
            }
            Err(e) => Err(Failure::Retry(e.to_string())),
        }
    }

    pub fn report(&self, body: &serde_json::Value) -> Result<bool, Failure> {
        Ok(
            self.post("", "application/json", body.to_string().as_bytes())?["watch"]
                .as_bool()
                .unwrap_or(false),
        )
    }

    /// 단계 로그의 `at` 줄부터 `lines` 줄 → PEP 가 가진 줄 수.
    pub fn log(&self, step: u32, at: u64, lines: u64, text: &[u8]) -> Result<u64, Failure> {
        let mut gz = GzEncoder::new(Vec::new(), Compression::default());
        let body = gz
            .write_all(text)
            .and_then(|_| gz.finish())
            .map_err(|e| Failure::Retry(e.to_string()))?;
        let got = self.post(
            &format!("/log/{step}?at={at}&lines={lines}"),
            "application/gzip",
            &body,
        )?;
        got["lines"]
            .as_u64()
            .ok_or_else(|| Failure::Retry("줄 수가 없는 응답".into()))
    }

    pub fn kubeconfig(&self, text: &[u8]) -> Result<(), Failure> {
        self.post("/kubeconfig", "application/yaml", text)
            .map(|_| ())
    }
}
