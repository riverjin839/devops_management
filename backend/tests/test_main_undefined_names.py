"""app/main.py 의 undefined name 회귀 방지.

드물게 타는 except/시드 분기의 미정의 이름은 그 분기가 실행될 때 NameError 로 원래 원인을 가린다.
"""
from pathlib import Path

import pytest

pyflakes_api = pytest.importorskip("pyflakes.api")
from pyflakes.reporter import Reporter  # noqa: E402

MAIN = Path(__file__).resolve().parents[1] / "app" / "main.py"


class _Collect(Reporter):
    def __init__(self):
        self.messages: list[str] = []

    def flake(self, message):
        self.messages.append(str(message))

    def syntaxError(self, filename, msg, lineno, offset, text):
        self.messages.append(f"{filename}:{lineno}: syntax error: {msg}")

    def unexpectedError(self, filename, msg):
        self.messages.append(f"{filename}: {msg}")


def test_main_has_no_undefined_names():
    reporter = _Collect()
    pyflakes_api.checkPath(str(MAIN), reporter)
    bad = [m for m in reporter.messages if "undefined name" in m or "syntax error" in m]
    assert not bad, "\n".join(bad)
