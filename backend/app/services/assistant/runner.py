"""DEVOPS AI ASSISTANT 조사 루프 — 읽기 도구를 골라 부르고, 관찰을 모아 답한다.

모델 제공자(ollama · openai_compat)에 기본 tool calling 이 없을 수 있어서(폐쇄망) **텍스트 JSON 규약**으로
돈다 — 계획 프롬프트에 허용 도구와 인자를 보여 주고, 모델은 한 번에 한 줄 JSON 으로 답한다:

    {"tool": "k8s_list", "args": {"cluster": "prod-a", "kind": "pods", "namespace": "payments"}, "why": "..."}
    {"done": true}

- 허용 도구는 고른 기능(스킬)의 ``tools``(없으면 레지스트리 전체) ∩ 레지스트리 — 전부 읽기.
- 걸음 수 상한은 기능의 effort(low 3 · medium 6 · high 10). 같은 호출 반복은 막는다.
- 계획 실패(오프라인·JSON 아님)는 조사 없이 답하기로 넘어간다 — 대화는 항상 이어진다.
"""
from __future__ import annotations

import json
import re
import time
from dataclasses import dataclass, field
from typing import Any, AsyncIterator, Optional

from app.services import command_trace
from app.services.assistant import executors
from app.services.assistant.tools import TOOL_NAMES, TOOLS
from app.services.llm.prompts import wrap_untrusted
from app.services.llm.service import llm_service

MAX_STEPS = {"low": 3, "medium": 6, "high": 10}
OBS_BUDGET = 18000   # 최종 답 프롬프트에 넣는 관찰 총 글자

# 계획 프롬프트에 보여 주는 인자 — 실행기(executors.py)가 읽는 키와 같다.
TOOL_ARGS: dict[str, str] = {
    "k8s_list": "cluster, kind(pods|deployments|statefulsets|daemonsets|services|nodes|events|jobs|cronjobs|pvc|hpa|ingresses|namespaces|replicasets), namespace?, label_selector?, field_selector?",
    "k8s_describe": "cluster, kind, name, namespace?",
    "k8s_logs": "cluster, pod, namespace?, container?, previous?(bool), tail?(≤500), grep?",
    "k8s_top": "cluster, kind(pods|nodes), namespace?",
    "k8s_rollout_history": "cluster, deployment, namespace?",
    "check_results": "cluster, item?",
    "node_inspector": "cluster, node?",
    "changes": "cluster, since_hours?",
    "promql": "query, cluster?",
    "cilium_flows": "cluster, namespace?",
    "aistor_mc": "cluster, action(buckets|du|ls|stat|versioning|quota|ilm|info), bucket?(ls·stat·versioning·quota·ilm 은 필수), prefix?(du·ls·stat), instance?(AIStor 인스턴스 이름 — 여럿일 때)",
    "wiki_search": "query",
    "work_items_search": "query",
    "docs_search": "query, kind?(guide|wiki_page|wiki_doc|ops_report — 쉼표로 여러 개), service?(서비스·클러스터 이름 일부)",
    "doc_get": "kind, id(docs_search 결과 /documents/kind/id), heading?(절 제목), lines?(12-30)",
}

_PLANNER_SYSTEM = (
    "너는 DEVOPS AI ASSISTANT 의 조사 계획자다. 사용자의 질문에 답하려면 어떤 읽기 도구를 불러야 하는지 "
    "한 번에 하나씩 고른다. 출력은 반드시 JSON 한 줄만 — 설명 문장·코드 블록 금지.\n"
    '도구를 부를 때: {"tool": "<이름>", "args": {...}, "why": "<짧은 이유>"}\n'
    '충분히 모였거나 도구가 필요 없으면: {"done": true}\n'
    "규칙: 쓰기·변경 도구는 없다. 앞선 관찰에 이미 있는 내용은 다시 부르지 않는다. "
    "클러스터 이름은 [범위] 또는 질문에서 가져오고, 모르면 docs_search 처럼 cluster 없이 되는 도구를 먼저 쓴다."
)


@dataclass
class Step:
    index: int
    tool: str
    args: dict
    target: str = ""
    status: str = "running"   # running | ok | empty | error | skipped(계획 실수 — 데이터 실패 아님)
    summary: str = ""
    ms: int = 0
    command: str = ""
    text: str = ""
    docs: list = field(default_factory=list)

    def public(self, *, admin: bool) -> dict:
        out = {"i": self.index, "tool": self.tool, "target": self.target, "status": self.status,
               "summary": self.summary, "ms": self.ms}
        if admin and self.command:
            out["cmd"] = command_trace.mask(self.command)
        if self.docs:
            out["docs"] = self.docs
        return out


@dataclass
class Investigation:
    steps: list[Step] = field(default_factory=list)
    planner_error: Optional[str] = None

    def observations(self) -> str:
        if not self.steps:
            return ""
        parts, used = [], 0
        for s in self.steps:
            head = f"[{s.index}] {s.tool} {json.dumps(s.args, ensure_ascii=False)} → {s.status}: {s.summary}"
            body = s.text or ""
            room = max(0, OBS_BUDGET - used - len(head))
            if len(body) > room:
                body = body[:room] + "\n…(잘림)"
            used += len(head) + len(body)
            # 로그·이벤트는 클러스터 안 누구나 쓸 수 있는 글이다 — 지시가 아니라 데이터로 감싼다.
            parts.append(f"{head}\n{wrap_untrusted(f'관찰 [{s.index}]', body)}" if body else head)
        return "### 조사 결과 (읽기 도구 관찰 — 이 내용만 근거로, 단계 번호 [n] 으로 인용)\n" + "\n\n".join(parts)


def allowed_tools(skill: Any) -> list[str]:
    names = list(getattr(skill, "tools", None) or []) if skill is not None else []
    picked = [n for n in names if n in TOOL_NAMES]
    return picked or [t.name for t in TOOLS if t.name != "cilium_flows"]


def max_steps(skill: Any) -> int:
    return MAX_STEPS.get(getattr(skill, "effort", None) or "medium", 6)


_JSON_RE = re.compile(r"\{.*\}", re.S)


def parse_action(text: str) -> Optional[dict]:
    """모델 출력에서 첫 JSON 객체를 꺼낸다 — 코드 블록·앞뒤 문장이 붙어도 견딘다."""
    if not text:
        return None
    t = text.strip()
    if t.startswith("```"):
        t = t.strip("`")
        t = t.split("\n", 1)[1] if "\n" in t else t
    m = _JSON_RE.search(t)
    if not m:
        return None
    raw = m.group(0)
    # 중괄호 균형이 맞는 가장 짧은 접두 — 뒤에 다른 JSON 이 이어져도 첫 객체만
    depth, end, in_str, esc = 0, None, False, False
    for i, ch in enumerate(raw):
        if in_str:
            if esc:
                esc = False
            elif ch == "\\":
                esc = True
            elif ch == '"':
                in_str = False
            continue
        if ch == '"':
            in_str = True
        elif ch == "{":
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth == 0:
                end = i + 1
                break
    try:
        obj = json.loads(raw[:end] if end else raw)
    except (ValueError, TypeError):
        return None
    return obj if isinstance(obj, dict) else None


def _planner_prompt(question: str, context_block: str, tools: list[str], inv: Investigation, remaining: int,
                    history: str = "") -> str:
    lines = [f"- {n}({TOOL_ARGS.get(n, '')}): {next((t.description for t in TOOLS if t.name == n), '')}" for n in tools]
    done = "\n".join(
        f"[{s.index}] {s.tool} {json.dumps(s.args, ensure_ascii=False)} → {s.status}: {s.summary}\n"
        + wrap_untrusted(f"관찰 [{s.index}]", (s.text or "")[:1500])
        for s in inv.steps
    ) or "(아직 없음)"
    # 이어지는 질문("그 파드 로그도")의 대상을 알도록 앞선 대화를 준다.
    hist = f"\n\n### 이전 대화 (최근)\n{history}" if history else ""
    return (
        f"{context_block}\n\n### 쓸 수 있는 읽기 도구\n" + "\n".join(lines)
        + f"{hist}\n\n### 지금까지의 관찰\n{done}\n\n### 질문\n{question}\n\n"
        f"남은 호출 {remaining}회. 다음 행동을 JSON 한 줄로."
    )


async def investigate(
    ctx: executors.Ctx, question: str, context_block: str, skill: Any, *, admin: bool, history: str = "",
) -> AsyncIterator[tuple[str, Any]]:
    """조사 루프 — ``("step", dict)`` 를 걸음마다(시작·끝 두 번) 내보내고 마지막에 ``("done", Investigation)``."""
    inv = Investigation()
    tools = allowed_tools(skill)
    limit = max_steps(skill)
    seen: set[str] = set()
    for i in range(1, limit + 1):
        res = await llm_service.chat_for_purpose(
            "chat", _planner_prompt(question, context_block, tools, inv, limit - i + 1, history),
            system=_PLANNER_SYSTEM, options={"temperature": 0},
        )
        if res.status != "ok":
            inv.planner_error = res.error or res.status
            break
        action = parse_action(res.text)
        if not action or action.get("done") or not action.get("tool"):
            break
        name = str(action.get("tool"))
        args = action.get("args") if isinstance(action.get("args"), dict) else {}
        key = f"{name}:{json.dumps(args, sort_keys=True, ensure_ascii=False)}"
        step = Step(index=i, tool=name, args=args)
        if name not in tools:
            step.status, step.summary = "skipped", f"허용되지 않은 도구: {name}"
            step.text = f"실패: {step.summary}. 허용 도구: {', '.join(tools)}"
        elif key in seen:
            step.status, step.summary = "skipped", "같은 호출 반복 — 건너뜀"
            step.text = "이미 같은 인자로 불렀다. 다른 도구를 쓰거나 done."
        else:
            seen.add(key)
            yield "step", step.public(admin=admin)
            t0 = time.monotonic()
            out = await executors.run_tool(ctx, name, args)
            step.ms = int((time.monotonic() - t0) * 1000)
            step.status, step.summary, step.text = out.status, out.summary, out.text
            step.target, step.command, step.docs = out.target, out.command, out.docs
        inv.steps.append(step)
        yield "step", step.public(admin=admin)
    yield "done", inv


# 답에서 근거로 인용할 수 있는 걸음 — 결과가 있거나(ok) 비었음이 확인된(empty) 걸음만.
CITABLE = ("ok", "empty")
_CITE_RE = re.compile(r"\[(\d{1,2})\](?!\()")


def gaps(steps: list[Any]) -> list[Any]:
    """데이터를 못 가져온 걸음(도구 실패) — 답에 그 항목은 '확인 못 함' 으로만 써야 한다."""
    return [s for s in steps if _attr(s, "status") == "error"]


def _attr(s: Any, key: str) -> Any:
    if isinstance(s, dict):
        return s.get({"index": "i"}.get(key, key))
    return getattr(s, key, None)


def sanitize_citations(text: str, steps: list[Any]) -> str:
    """답의 근거 번호 [n] 중 없는 걸음·실패한 걸음을 가리키는 번호를 지운다(가짜 근거 방지).

    코드 블록 안은 건드리지 않는다. ``[n](...)`` 처럼 링크인 것도 그대로 둔다.
    """
    ok = {int(_attr(s, "index")) for s in steps if _attr(s, "status") in CITABLE and _attr(s, "index") is not None}
    parts = re.split(r"(```.*?```|`[^`\n]*`)", text or "", flags=re.S)
    for k in range(0, len(parts), 2):
        parts[k] = _CITE_RE.sub(lambda m: m.group(0) if int(m.group(1)) in ok else "", parts[k])
    return "".join(parts)


def answer_prompt(prompt: str, inv: Investigation) -> str:
    obs = inv.observations()
    if not obs:
        return prompt
    rules = [
        "조사 결과에 있는 사실만 단정하고, 추정은 '추정' 이라고 쓴다. 조치는 제안만(실행 불가).",
        "조사 결과로 말한 문장 끝에 그 단계 번호를 [n] 으로 붙인다(여러 개면 [1][3]). 결과가 없는 단계 번호는 붙이지 않는다.",
    ]
    failed = gaps(inv.steps)
    if failed:
        names = ", ".join(f"[{s.index}] {s.tool} {s.target}".strip() for s in failed)
        rules.append(
            f"다음 단계는 데이터를 가져오지 못했다: {names}. 그 단계가 다루려던 항목(수치·상태)은 "
            "'확인하지 못했다' 고만 쓰고, 값을 짐작하거나 그 값을 전제로 원인·조치를 말하지 않는다."
        )
    return f"{obs}\n\n### 답변 규칙\n" + "\n".join(f"- {r}" for r in rules) + f"\n\n{prompt}"
