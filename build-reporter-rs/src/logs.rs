//! 단계마다 로그 파일 하나. 메모리에 쌓지 않고, 보낸 줄 다음부터 읽어 보낸다.

use std::collections::BTreeMap;
use std::fs::{File, OpenOptions};
use std::io::{BufRead, BufReader, Read, Seek, SeekFrom, Write};
use std::path::PathBuf;

use crate::client::{Client, Failure};

/// 한 번에 보내는 크기(압축 전)
const CHUNK: usize = 4_000_000;
const MAX_LINE: usize = 20_000;

#[derive(Default)]
struct Sent {
    lines: u64,
    bytes: u64,
    total: u64,
}

pub struct Logs {
    dir: PathBuf,
    open: Option<(u32, File)>,
    sent: BTreeMap<u32, Sent>,
}

impl Logs {
    pub fn new(dir: PathBuf) -> std::io::Result<Self> {
        std::fs::create_dir_all(&dir)?;
        Ok(Logs {
            dir,
            open: None,
            sent: BTreeMap::new(),
        })
    }

    fn path(&self, step: u32) -> PathBuf {
        self.dir.join(format!("{step}.log"))
    }

    pub fn write(&mut self, step: u32, line: &str) -> std::io::Result<()> {
        if self.open.as_ref().map(|o| o.0) != Some(step) {
            self.open = Some((
                step,
                OpenOptions::new()
                    .create(true)
                    .append(true)
                    .open(self.path(step))?,
            ));
        }
        let mut end = line.len().min(MAX_LINE);
        while !line.is_char_boundary(end) {
            end -= 1;
        }
        let f = &mut self.open.as_mut().unwrap().1;
        f.write_all(format!("{}\n", &line[..end]).as_bytes())?;
        self.sent.entry(step).or_default().total += 1;
        Ok(())
    }

    /// 아직 보내지 않은 줄을 보낸다. `current` 단계는 `live` 일 때만.
    pub fn send(
        &mut self,
        client: &Client,
        current: Option<u32>,
        live: bool,
    ) -> Result<(), Failure> {
        let steps: Vec<u32> = self
            .sent
            .iter()
            .filter(|(no, s)| s.lines < s.total && (live || Some(**no) != current))
            .map(|(no, _)| *no)
            .collect();
        for no in steps {
            while self.sent[&no].lines < self.sent[&no].total {
                self.chunk(client, no)?;
            }
        }
        Ok(())
    }

    fn chunk(&mut self, client: &Client, no: u32) -> Result<(), Failure> {
        let io = |e: std::io::Error| Failure::Retry(e.to_string());
        let path = self.path(no);
        let s = self.sent.get_mut(&no).unwrap();
        let mut f = File::open(&path).map_err(io)?;
        f.seek(SeekFrom::Start(s.bytes)).map_err(io)?;
        let (mut r, mut buf, mut lines) = (BufReader::new(f), Vec::new(), 0);
        while buf.len() < CHUNK && s.lines + lines < s.total {
            r.read_until(b'\n', &mut buf).map_err(io)?;
            lines += 1;
        }
        let have = client.log(no, s.lines, lines, &buf)?;
        if have == s.lines + lines {
            s.bytes += buf.len() as u64;
            s.lines = have;
        } else if have > s.total {
            return Err(Failure::Refused(format!("로그 {no} 의 줄 수가 맞지 않음")));
        } else {
            // 답을 받지 못한 조각이 이미 들어가 있었다 — PEP 가 가진 줄 다음으로 옮긴다
            let mut head = BufReader::new(File::open(&path).map_err(io)?);
            let mut skip = Vec::new();
            for _ in 0..have {
                head.read_until(b'\n', &mut skip).map_err(io)?;
            }
            s.bytes = skip.len() as u64;
            s.lines = have;
        }
        Ok(())
    }

    pub fn tail(&self, step: u32, bytes: u64) -> String {
        let mut text = Vec::new();
        if let Ok(mut f) = File::open(self.path(step)) {
            let len = f.metadata().map(|m| m.len()).unwrap_or(0);
            let _ = f.seek(SeekFrom::Start(len.saturating_sub(bytes)));
            let _ = f.read_to_end(&mut text);
        }
        String::from_utf8_lossy(&text).into_owned()
    }
}
