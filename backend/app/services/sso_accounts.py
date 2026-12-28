"""SSO 로그인(OIDC·사내 토큰 SSO)이 함께 쓰는 PEP 계정 자동 생성."""
from __future__ import annotations

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models.user import User
from app.services import audit_logger

PROVISION_ROLES = ("viewer", "operator")


def provision_user(db: Session, *, username: str, display_name: str | None, email: str | None,
                   role: str, method: str) -> User | None:
    role = role if role in PROVISION_ROLES else "viewer"
    # 담당자 명부 규칙상 로그인 계정은 사번(employee_id)을 가진 행이다 — 비어 있는 사번이면 username
    # 을 사번으로 함께 둬 명부 저장(사번 비움 = 계정 해제)이 이 계정을 지우지 않게 한다.
    emp_taken = db.query(User.id).filter(User.employee_id == username).first() is not None
    user = User(
        username=username,
        hashed_password=None,  # 비밀번호 로그인 불가(verify_password 가 None 해시를 거부)
        role=role,
        display_name=(display_name or username)[:128],
        email=email[:255] if email else None,
        employee_id=None if emp_taken else username,
        is_active=True,
        must_change_password=False,
    )
    db.add(user)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        # 동시 첫 로그인 경쟁 — 다른 요청이 먼저 만들었으면 그 행을 쓴다.
        return db.query(User).filter(User.username == username).first()
    db.refresh(user)
    audit_logger.record(
        db,
        action="user.create",
        actor=user,
        status="success",
        target_type="user",
        target_id=user.id,
        details={"username": username, "role": role, "method": f"{method}_auto_provision"},
    )
    return user
