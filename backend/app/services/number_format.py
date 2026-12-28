"""문장에 넣는 수량 표기 — 세 자리마다 쉼표(D-334).

타입이 확실한 int/float 는 f-string 서식 `{n:,}` 로 충분하다. 설정(JSON)·조회 결과처럼
None 이나 글자가 섞일 수 있는 값만 이 함수로 감싼다(`:,` 는 그런 값에서 예외를 낸다).
"""
from typing import Any


def fmt_num(v: Any) -> str:
    return f"{v:,}" if isinstance(v, (int, float)) and not isinstance(v, bool) else str(v)
