"""OpenAI-호환 API provider — 사내 LLM 서비스(vLLM, LiteLLM, 사내 게이트웨이 등) 연결용.

``POST {base_url}/v1/chat/completions`` (Bearer 인증 optional) 를 호출한다.
사내 게이트웨이가 표준과 미세하게 다를 수 있어 응답 파싱은 방어적으로 한다 —
어떤 형태 불일치도 예외 전파 없이 ``status="error"`` 로 구조화한다.
"""
from __future__ import annotations

import json
import logging
from dataclasses import dataclass, field
from datetime import datetime
from typing import AsyncIterator, Optional

import httpx

from app.services.llm.base import BaseLLMProvider, LLMProfile, LLMResult, LLMStreamChunk

logger = logging.getLogger(__name__)


class OpenAICompatProvider(BaseLLMProvider):
    def _headers(self) -> dict:
        return self.profile.request_headers(self.api_key, json_body=True)

    def _client(self, timeout: float) -> httpx.AsyncClient:
        return httpx.AsyncClient(**self.profile.client_kwargs(timeout))

    async def chat(
        self,
        prompt: str,
        *,
        system: Optional[str] = None,
        options: Optional[dict] = None,
    ) -> LLMResult:
        opts = dict(options or {})
        schema = opts.pop("json_schema", None)
        result = await self._chat_once(prompt, system=system, options=opts, schema=schema)
        if schema is not None and result.error == "http_400":
            # response_format(json_schema)을 지원하지 않는 OpenAI-호환 서버 — 스키마 없이 재시도.
            logger.warning("OpenAI-compat 서버가 response_format 을 거부(HTTP 400) — 스키마 없이 재시도 (profile=%s)",
                           self.profile.name)
            result = await self._chat_once(prompt, system=system, options=opts, schema=None)
        return result

    async def _chat_once(
        self,
        prompt: str,
        *,
        system: Optional[str],
        options: Optional[dict],
        schema: Optional[dict],
    ) -> LLMResult:
        p = self.profile
        messages: list[dict] = []
        if system:
            messages.append({"role": "system", "content": system})
        messages.append({"role": "user", "content": prompt})
        payload: dict = {"model": p.model, "messages": messages, "stream": False}
        if schema is not None:
            payload["response_format"] = {
                "type": "json_schema",
                "json_schema": {"name": "pep_output", "schema": schema},
            }
        if options:
            # Ollama options 형태({"temperature":…, "num_predict":…})를 OpenAI 파라미터로 변환
            if "temperature" in options:
                payload["temperature"] = options["temperature"]
            if "num_predict" in options:
                payload["max_tokens"] = options["num_predict"]
            if "max_tokens" in options:
                payload["max_tokens"] = options["max_tokens"]
        start = datetime.utcnow()
        try:
            async with self._client(p.timeout_seconds) as client:
                resp = await client.post(
                    p.api_url("/chat/completions"),
                    json=payload,
                    headers=self._headers(),
                )
                resp.raise_for_status()
                data = resp.json()
                choices = data.get("choices") or []
                content = ""
                if choices and isinstance(choices[0], dict):
                    content = ((choices[0].get("message") or {}).get("content")) or ""
                if not content:
                    logger.warning("OpenAI-compat response missing content (profile=%s)", p.name)
                    return self._fail("error", "empty_or_unexpected_response", start)
                usage = data.get("usage") or {}
                return LLMResult(
                    status="ok",
                    text=content,
                    model=data.get("model", p.model),
                    profile=p.name,
                    latency_ms=_elapsed_ms(start),
                    prompt_tokens=usage.get("prompt_tokens"),
                    completion_tokens=usage.get("completion_tokens"),
                )
        except httpx.ConnectError:
            logger.warning("OpenAI-compat connect error (profile=%s)", p.name)
            return self._fail("offline", "connect_error", start)
        except httpx.TimeoutException:
            logger.warning("OpenAI-compat request timed out after %ss (profile=%s)", p.timeout_seconds, p.name)
            return self._fail("offline", f"timeout_{p.timeout_seconds}s", start)
        except httpx.HTTPStatusError as exc:
            code = exc.response.status_code
            logger.warning("OpenAI-compat returned HTTP %s (profile=%s): %s",
                           code, p.name, exc.response.text[:200])
            if code in (401, 403):
                return self._fail("error", f"auth_failed_http_{code}", start)
            return self._fail("error", f"http_{code}", start)
        except Exception as exc:  # noqa: BLE001
            logger.exception("Unexpected error calling OpenAI-compat endpoint (profile=%s): %s", p.name, exc)
            return self._fail("error", str(exc)[:200], start)

    async def chat_stream(
        self,
        prompt: str,
        *,
        system: Optional[str] = None,
        options: Optional[dict] = None,
    ) -> AsyncIterator[LLMStreamChunk]:
        p = self.profile
        messages: list[dict] = []
        if system:
            messages.append({"role": "system", "content": system})
        messages.append({"role": "user", "content": prompt})
        payload: dict = {"model": p.model, "messages": messages, "stream": True}
        if options:
            if "temperature" in options:
                payload["temperature"] = options["temperature"]
            if "num_predict" in options:
                payload["max_tokens"] = options["num_predict"]
            if "max_tokens" in options:
                payload["max_tokens"] = options["max_tokens"]
        started = False
        model_seen = p.model
        try:
            async with self._client(p.timeout_seconds) as client:
                async with client.stream(
                    "POST", p.api_url("/chat/completions"),
                    json=payload, headers=self._headers(),
                ) as resp:
                    resp.raise_for_status()
                    async for raw_line in resp.aiter_lines():
                        line = raw_line.strip()
                        if not line or not line.startswith("data:"):
                            continue
                        data = line[len("data:"):].strip()
                        if data == "[DONE]":
                            break
                        try:
                            obj = json.loads(data)
                        except ValueError:
                            continue
                        model_seen = obj.get("model", model_seen)
                        choices = obj.get("choices") or []
                        if choices and isinstance(choices[0], dict):
                            delta = (choices[0].get("delta") or {}).get("content") or ""
                            if delta:
                                started = True
                                yield LLMStreamChunk(delta=delta, profile=p.name, model=model_seen)
                    yield LLMStreamChunk(done=True, status="ok" if started else "error",
                                         profile=p.name, model=model_seen,
                                         error=None if started else "empty_or_unexpected_response")
        except httpx.ConnectError:
            logger.warning("OpenAI-compat connect error (profile=%s, stream)", p.name)
            yield LLMStreamChunk(done=True, status="offline", profile=p.name, model=p.model, error="connect_error")
        except httpx.TimeoutException:
            logger.warning("OpenAI-compat stream timed out after %ss (profile=%s)", p.timeout_seconds, p.name)
            yield LLMStreamChunk(done=True, status="offline", profile=p.name, model=p.model,
                                 error=f"timeout_{p.timeout_seconds}s")
        except httpx.HTTPStatusError as exc:
            code = exc.response.status_code
            logger.warning("OpenAI-compat returned HTTP %s (profile=%s, stream)", code, p.name)
            err = f"auth_failed_http_{code}" if code in (401, 403) else f"http_{code}"
            yield LLMStreamChunk(done=True, status="error", profile=p.name, model=p.model, error=err)
        except Exception as exc:  # noqa: BLE001
            logger.exception("Unexpected error in OpenAI-compat stream (profile=%s): %s", p.name, exc)
            yield LLMStreamChunk(done=True, status="error", profile=p.name, model=p.model, error=str(exc)[:200])

    async def embed(self, text: str, *, model: Optional[str] = None) -> Optional[list[float]]:
        if not text or not text.strip():
            return None
        p = self.profile
        try:
            async with self._client(p.timeout_seconds) as client:
                resp = await client.post(
                    p.api_url("/embeddings"),
                    json={"model": model or p.model, "input": text},
                    headers=self._headers(),
                )
                resp.raise_for_status()
                data = resp.json().get("data") or []
                if data and isinstance(data[0], dict):
                    return data[0].get("embedding") or None
                return None
        except Exception as exc:  # noqa: BLE001
            logger.warning("OpenAI-compat embeddings failed (profile=%s): %s", p.name, exc)
            return None

    async def health(self) -> dict:
        p = self.profile
        start = datetime.utcnow()
        try:
            async with self._client(5) as client:
                resp = await client.get(p.api_url("/models"), headers=self._headers())
                if resp.status_code == 200:
                    return {"status": "online", "model": p.model, "detail": "",
                            "latency_ms": _elapsed_ms(start)}
                if resp.status_code in (401, 403):
                    return {"status": "offline", "model": p.model,
                            "detail": f"인증 실패 (HTTP {resp.status_code}) — API 키를 확인하세요.",
                            "latency_ms": _elapsed_ms(start)}
                return {"status": "offline", "model": p.model,
                        "detail": f"HTTP {resp.status_code}", "latency_ms": _elapsed_ms(start)}
        except Exception as exc:  # noqa: BLE001
            logger.debug("OpenAI-compat health-check failed (profile=%s): %s", p.name, exc)
            return {"status": "offline", "model": p.model, "detail": str(exc)[:200],
                    "latency_ms": _elapsed_ms(start)}

    async def list_models(self) -> list[str]:
        models, _ = await self.list_models_detailed()
        return models

    async def list_models_detailed(self) -> tuple[list[str], Optional[str]]:
        """모델 목록 — 표준 ``/v1/models`` 가 없는 서버(LiteLLM 신버전 등)도 후보 경로를 차례로 시도한다.

        실패 사유는 버리지 않고 함께 돌려준다(화면 표시용).
        """
        try:
            async with self._client(10) as client:
                probe = await probe_model_list(self.profile, client, self._headers(),
                                               has_key=bool(self.api_key))
        except Exception as exc:  # noqa: BLE001
            return [], f"모델 목록 조회 실패: {type(exc).__name__}: {str(exc)[:200]}"
        return probe.models, probe.error

    def _fail(self, status: str, error: str, start: datetime) -> LLMResult:
        return LLMResult(status=status, profile=self.profile.name,
                         model=self.profile.model, error=error,
                         latency_ms=_elapsed_ms(start))


@dataclass
class ModelListProbe:
    """모델 목록 조회 결과 — 어느 경로에서 받았는지·시도한 경로별 결과까지 남긴다(진단 로그용)."""

    models: list[str] = field(default_factory=list)
    source: Optional[str] = None                      # 목록을 받은 URL
    attempts: list[str] = field(default_factory=list)  # "GET <url> → HTTP 404" …
    last_response: Optional[httpx.Response] = None    # 힌트 계산용(마지막 실패 응답)
    exception: Optional[Exception] = None              # 연결·TLS 등 요청 자체 실패
    litellm: bool = False
    error: Optional[str] = None


def model_list_candidates(profile: LLMProfile) -> list[tuple[str, str]]:
    """(URL, 파싱 키) 후보 — 표준 OpenAI 경로부터 LiteLLM 전용 경로까지.

    LiteLLM 은 버전·배포에 따라 ``/v1/models`` 대신 ``/models`` 만 열려 있거나, 키에 따라 목록이 비고
    ``/model_group/info``(공개 별칭)·``/model/info``(model_list) 로만 보이는 경우가 있다.
    """
    root = profile.base_url
    if profile.api_path and root.endswith(profile.api_path):
        root = root[: -len(profile.api_path)]
    cands = [
        (profile.api_url("/models"), "id"),
        (f"{root}/models", "id"),
        (f"{root}/model_group/info", "model_group"),
        (f"{root}/model/info", "model_name"),
        (f"{root}/v1/model/info", "model_name"),
    ]
    seen: set[str] = set()
    out = []
    for url, key in cands:
        if url not in seen:
            seen.add(url)
            out.append((url, key))
    return out


def _parse_models(payload: object) -> list[str]:
    data = payload.get("data") if isinstance(payload, dict) else payload
    out: list[str] = []
    for m in data or []:
        if isinstance(m, str):
            name = m
        elif isinstance(m, dict):
            name = m.get("id") or m.get("model_group") or m.get("model_name") or ""
        else:
            continue
        if name and name not in out:
            out.append(str(name))
    return out


def _looks_litellm(resp: httpx.Response) -> bool:
    if any(k.lower().startswith("x-litellm") for k in resp.headers):
        return True
    return "litellm" in (resp.headers.get("server") or "").lower() or "litellm" in resp.text[:500].lower()


async def probe_model_list(profile: LLMProfile, client: httpx.AsyncClient, headers: dict,
                           *, has_key: bool = True) -> ModelListProbe:
    """후보 경로를 순서대로 GET 해 처음으로 모델이 나온 곳을 쓴다. 절대 raise 하지 않는다.

    인증 실패(401/403/407)나 연결 자체 실패는 다른 경로도 같은 결과라 바로 멈춘다.
    """
    res = ModelListProbe()
    for url, _key in model_list_candidates(profile):
        try:
            r = await client.get(url, headers=headers)
        except Exception as exc:  # noqa: BLE001
            res.exception = exc
            res.attempts.append(f"GET {url} → {type(exc).__name__}: {str(exc)[:120]}")
            break
        res.litellm = res.litellm or _looks_litellm(r)
        if r.status_code != 200:
            server = r.headers.get("server", "")
            via = f" (server: {server})" if server else ""
            res.attempts.append(f"GET {url} → HTTP {r.status_code}{via}: {r.text.strip()[:120]}")
            res.last_response = r
            if r.status_code in (401, 403, 407):
                break
            continue
        try:
            models = _parse_models(r.json())
        except ValueError:
            res.attempts.append(f"GET {url} → HTTP 200 이지만 JSON 이 아니다: {r.text.strip()[:80]}")
            res.last_response = r
            continue
        res.attempts.append(f"GET {url} → HTTP 200 · 모델 {len(models):,}개")
        if models:
            res.models, res.source = models, url
            return res
    reason = "; ".join(res.attempts) or "시도한 경로 없음"
    if not has_key and res.litellm:
        reason = "API 키 미지정 — LiteLLM 은 키(sk-…)가 없으면 목록을 주지 않는다. " + reason
    elif res.litellm and all("HTTP 200" in a for a in res.attempts if "HTTP" in a):
        reason = ("LiteLLM 이 빈 목록을 돌려줬다 — 키의 허용 모델(LiteLLM UI → Keys → Models)을 확인하거나 "
                  "라우팅 표에 별칭을 직접 입력한다. " + reason)
    res.error = reason
    return res


def _elapsed_ms(start: datetime) -> int:
    return int((datetime.utcnow() - start).total_seconds() * 1000)
