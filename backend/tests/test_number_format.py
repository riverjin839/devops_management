"""문장 속 수량 표기(D-334) — 숫자만 쉼표, 숫자가 아니면 예외 없이 그대로."""
import pytest

from app.services.number_format import fmt_num


@pytest.mark.parametrize("value, expected", [
    (1234567, "1,234,567"), (1234.5, "1,234.5"), (999, "999"), (None, "None"), ("1234", "1234"), (True, "True"),
])
def test_fmt_num(value, expected):
    assert fmt_num(value) == expected
