"""K8S 구축 관리 — 구성(Git), 점검(K8S 인스펙터), 실행(K8S Job), 이력(PEP DB)."""
from sqlalchemy.orm import Session

from app.models.cluster import Cluster
from app.models.cluster_build import ClusterBuild


class BuildError(Exception):
    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status, self.message = status, message


def live_clusters(db: Session) -> list[Cluster]:
    """정기 수집·점검 대상 — 아직 설치하지 않은 클러스터는 뺀다."""
    preparing = db.query(ClusterBuild.cluster_id).filter(ClusterBuild.preparing.is_(True))
    return db.query(Cluster).filter(Cluster.id.notin_(preparing)).all()
