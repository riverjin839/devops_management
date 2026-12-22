//! TCP 연결 상태별 개수 — `ss` 와 같은 커널 조회(netlink `sock_diag`)를 쓴다. 소켓이 수만 개여도 주소를 글자로 만들지 않아 가볍다.
//! 커널에 `tcp_diag` 가 없으면 `/proc/net/tcp`·`tcp6` 를 한 줄씩 센다. 노드 네트워크 네임스페이스의 소켓만 보인다(파드 안 연결 제외).
use crate::util::io_reason;
use std::fs::File;
use std::io::{self, BufRead, BufReader};
use std::os::fd::{AsRawFd, FromRawFd, OwnedFd};

/// 커널 상태 번호(1부터) 순서의 이름 — `ss state <이름>` 에 그대로 쓸 수 있다.
const STATES: [&str; 11] = [
    "established",
    "syn-sent",
    "syn-recv",
    "fin-wait-1",
    "fin-wait-2",
    "time-wait",
    "closed",
    "close-wait",
    "last-ack",
    "listening",
    "closing",
];
/// 응답 전의 연결 요청 — `ss` 처럼 syn-recv 로 센다.
const NEW_SYN_RECV: usize = 12;

const SOCK_DIAG_BY_FAMILY: u16 = 20;
const NLMSG_HDR: usize = 16;
/// `nlmsghdr` + `inet_diag_req_v2`
const REQUEST: usize = NLMSG_HDR + 56;

type Counts = [u64; STATES.len()];

pub fn summary() -> Result<String, String> {
    let counts = from_netlink()
        .or_else(|_| from_proc())
        .map_err(|e| io_reason(&e))?;
    Ok(STATES
        .iter()
        .zip(counts)
        .map(|(name, n)| format!("{name} {n}\n"))
        .collect())
}

fn add(counts: &mut Counts, state: usize) {
    let state = if state == NEW_SYN_RECV { 3 } else { state };
    if (1..=STATES.len()).contains(&state) {
        counts[state - 1] += 1;
    }
}

fn from_netlink() -> io::Result<Counts> {
    // SAFETY: 인자가 상수인 socket 호출이고, 성공한 fd 는 OwnedFd 가 닫는다.
    let sock = unsafe {
        let fd = libc::socket(
            libc::AF_NETLINK,
            libc::SOCK_DGRAM | libc::SOCK_CLOEXEC,
            libc::NETLINK_SOCK_DIAG,
        );
        if fd < 0 {
            return Err(io::Error::last_os_error());
        }
        OwnedFd::from_raw_fd(fd)
    };
    let timeout = libc::timeval {
        tv_sec: 5,
        tv_usec: 0,
    };
    // SAFETY: timeout 은 호출 동안 살아 있고 길이가 맞는다.
    let set = unsafe {
        libc::setsockopt(
            sock.as_raw_fd(),
            libc::SOL_SOCKET,
            libc::SO_RCVTIMEO,
            (&raw const timeout).cast(),
            size_of_val(&timeout) as u32,
        )
    };
    if set < 0 {
        return Err(io::Error::last_os_error());
    }
    let mut counts = Counts::default();
    for family in [libc::AF_INET, libc::AF_INET6] {
        dump(&sock, family as u8, &mut counts)?;
    }
    Ok(counts)
}

fn dump(sock: &OwnedFd, family: u8, counts: &mut Counts) -> io::Result<()> {
    let mut req = [0u8; REQUEST];
    req[0..4].copy_from_slice(&(REQUEST as u32).to_ne_bytes());
    req[4..6].copy_from_slice(&SOCK_DIAG_BY_FAMILY.to_ne_bytes());
    req[6..8].copy_from_slice(&((libc::NLM_F_REQUEST | libc::NLM_F_DUMP) as u16).to_ne_bytes());
    req[NLMSG_HDR] = family;
    req[NLMSG_HDR + 1] = libc::IPPROTO_TCP as u8;
    req[NLMSG_HDR + 4..NLMSG_HDR + 8].copy_from_slice(&u32::MAX.to_ne_bytes()); // 모든 상태
                                                                                // SAFETY: req 는 호출 동안 살아 있고 길이가 맞는다.
    if unsafe { libc::send(sock.as_raw_fd(), req.as_ptr().cast(), req.len(), 0) } < 0 {
        return Err(io::Error::last_os_error());
    }
    let mut buf = vec![0u8; 64 * 1024];
    loop {
        // SAFETY: buf 는 호출 동안 살아 있고 길이가 맞는다.
        let n = unsafe { libc::recv(sock.as_raw_fd(), buf.as_mut_ptr().cast(), buf.len(), 0) };
        if n < 0 {
            return Err(io::Error::last_os_error());
        }
        if parse(&buf[..n as usize], counts)? {
            return Ok(());
        }
    }
}

/// 응답 묶음 하나를 센다. 마지막 묶음이면 true.
fn parse(mut msgs: &[u8], counts: &mut Counts) -> io::Result<bool> {
    let bad = || io::Error::from(io::ErrorKind::InvalidData);
    if msgs.is_empty() {
        return Err(bad());
    }
    while msgs.len() >= NLMSG_HDR {
        let len = u32::from_ne_bytes(msgs[0..4].try_into().map_err(|_| bad())?) as usize;
        let kind = i32::from(u16::from_ne_bytes([msgs[4], msgs[5]]));
        let body = msgs.get(NLMSG_HDR..len).ok_or_else(bad)?;
        match kind {
            libc::NLMSG_DONE => return Ok(true),
            libc::NLMSG_ERROR => {
                let code = body.get(0..4).ok_or_else(bad)?;
                let code = i32::from_ne_bytes(code.try_into().map_err(|_| bad())?);
                return Err(io::Error::from_raw_os_error(-code));
            }
            _ => add(counts, usize::from(*body.get(1).ok_or_else(bad)?)),
        }
        msgs = msgs.get(len.next_multiple_of(4)..).unwrap_or(&[]);
    }
    Ok(false)
}

fn from_proc() -> io::Result<Counts> {
    let mut counts = Counts::default();
    count_proc(File::open("/proc/net/tcp")?, &mut counts)?;
    if let Ok(f) = File::open("/proc/net/tcp6") {
        count_proc(f, &mut counts)?; // IPv6 를 끈 노드에는 없다
    }
    Ok(counts)
}

fn count_proc(f: impl io::Read, counts: &mut Counts) -> io::Result<()> {
    for line in BufReader::new(f).lines().skip(1) {
        if let Some(state) = line?.split_whitespace().nth(3) {
            add(counts, usize::from_str_radix(state, 16).unwrap_or(0));
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::{TcpListener, TcpStream};

    fn msg(kind: u16, body: &[u8]) -> Vec<u8> {
        let len = NLMSG_HDR + body.len();
        let mut m = (len as u32).to_ne_bytes().to_vec();
        m.extend(kind.to_ne_bytes());
        m.extend([0u8; 10]);
        m.extend(body);
        m.resize(len.next_multiple_of(4), 0);
        m
    }

    #[test]
    fn netlink_messages() {
        let mut c = Counts::default();
        let mut buf = msg(SOCK_DIAG_BY_FAMILY, &[2, 1, 0, 0, 9]);
        buf.extend(msg(SOCK_DIAG_BY_FAMILY, &[2, 12]));
        assert!(!parse(&buf, &mut c).unwrap());
        assert!(parse(&msg(3, &[0; 4]), &mut c).unwrap());
        assert_eq!((c[0], c[2]), (1, 1));
        let denied = parse(&msg(2, &(-1i32).to_ne_bytes()), &mut c).unwrap_err();
        assert_eq!(denied.raw_os_error(), Some(1));
        let mut cut = msg(SOCK_DIAG_BY_FAMILY, &[2, 1]);
        cut[0] = 200;
        assert!(parse(&cut, &mut c).is_err());
    }

    #[test]
    fn both_sources_see_live_sockets() {
        let l = TcpListener::bind("127.0.0.1:0").unwrap();
        let _client = TcpStream::connect(l.local_addr().unwrap()).unwrap();
        let proc = from_proc().unwrap();
        assert!(proc[9] >= 1 && proc[0] >= 2, "{proc:?}");
        if let Ok(nl) = from_netlink() {
            assert!(nl[9] >= 1 && nl[0] >= 2, "{nl:?}");
        }
        assert!(summary().unwrap().contains("\nlistening "));
    }
}
