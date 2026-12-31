"""K8S 부하 테스트 — 대상 클러스터에 테스트 파드를 띄워 fio · iperf3 · etcdctl 을 돌린다(SSH 없음)."""


class LoadTestError(Exception):
    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status, self.message = status, message
