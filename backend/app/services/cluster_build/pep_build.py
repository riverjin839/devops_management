"""설치 Job 안에서 도는 Ansible 콜백 — 플레이·태스크·호스트별 결과를 표식 줄로 흘린다. 앱이 import 하지 않는다.

ansible-playbook 의 보통 출력과 같은 stdout 에 쓰므로 로그와 진행의 순서가 어긋나지 않는다. 표식 줄은 보고기가 걸러 낸다.
"""
import json
import re
import sys

from ansible.plugins.callback import CallbackBase

MARK = "\x1ePEP "


class CallbackModule(CallbackBase):
    CALLBACK_VERSION = 2.0
    CALLBACK_TYPE = "notification"
    CALLBACK_NAME = "pep_build"
    CALLBACK_NEEDS_ENABLED = True

    def _put(self, **event):
        sys.stdout.write(MARK + json.dumps(event, ensure_ascii=False) + "\n")
        sys.stdout.flush()

    @staticmethod
    def _why(data):
        if data.get("_ansible_no_log"):
            return "Kubespray 가 출력을 가림 — 변수 unsafe_show_logs 를 true 로 두고 다시 실행하면 보임"
        msg = str(data.get("msg") or data.get("reason") or "")
        if msg in ("", "non-zero return code"):         # 명령 실패는 이유가 stderr 에 있다
            text = str(data.get("stderr") or data.get("stdout") or msg)
            msg = "\n".join(x for x in text.splitlines() if re.search(r"\b(error|fatal|failed)\b", x, re.I)) or text
        # 저장소가 준 내려받기 주소에는 서명이 붙어 온다
        return re.sub(r"(https?://[^\s\"'?]+)\?[^\s\"'\\]+", r"\1", msg).strip()[:2000]

    def _host(self, result, status):
        # 새 ansible-core 는 result.result, 옛 버전은 result._result
        data = getattr(result, "_result", None) or getattr(result, "result", None) or {}
        host = (getattr(result, "_host", None) or result.host).get_name()
        msg = ""
        if status in ("failed", "unreachable", "ignored"):
            msg = self._why(data)
        self._put(e="host", h=host, s=status, m=msg)

    def v2_playbook_on_play_start(self, play):
        self._put(e="play", n=play.get_name() or "")

    def v2_playbook_on_task_start(self, task, is_conditional):
        self._put(e="task", n=task.get_name() or "")

    def v2_playbook_on_handler_task_start(self, task):
        self._put(e="task", n=task.get_name() or "")

    def v2_runner_on_ok(self, result):
        data = getattr(result, "_result", None) or getattr(result, "result", None) or {}
        self._host(result, "changed" if data.get("changed") else "ok")

    def v2_runner_on_failed(self, result, ignore_errors=False):
        self._host(result, "ignored" if ignore_errors else "failed")

    def v2_runner_on_unreachable(self, result):
        self._host(result, "unreachable")

    def v2_runner_on_skipped(self, result):
        self._host(result, "skipped")
