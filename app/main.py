"""Twilio webhooks and the ConversationRelay WebSocket.

Call flow: Twilio POSTs /voice -> we answer with TwiML that connects the call to
ConversationRelay -> Twilio opens /ws and sends what the caller says as text ->
we stream the character's reply back as text tokens, which Twilio speaks.
"""

import asyncio
import json
import logging
import secrets
from xml.sax.saxutils import quoteattr

from fastapi import FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import PlainTextResponse, Response
from twilio.request_validator import RequestValidator

from .characters import CHARACTERS, TONY
from .config import settings
from .llm import LLM, ClaudeLLM
from .session import CallSession

log = logging.getLogger("pickup")
logging.basicConfig(level=logging.INFO)

app = FastAPI(title="Pick Up")
app.state.llm = None  # created on first call; tests replace it
# Tokens handed out by /voice, so only calls we answered can open /ws.
app.state.call_tokens = set()


def get_llm() -> LLM:
    if app.state.llm is None:
        app.state.llm = ClaudeLLM(settings.character_model, settings.character_effort)
    return app.state.llm


@app.get("/health")
async def health() -> PlainTextResponse:
    return PlainTextResponse("ok")


@app.post("/voice")
async def voice(request: Request) -> Response:
    form = dict(await request.form())
    host = settings.public_host or request.headers.get("host", "")
    if settings.twilio_auth_token:
        url = f"https://{host}{request.url.path}"
        signature = request.headers.get("X-Twilio-Signature", "")
        if not RequestValidator(settings.twilio_auth_token).validate(url, form, signature):
            raise HTTPException(status_code=403, detail="bad Twilio signature")

    character = TONY
    token = secrets.token_urlsafe(16)
    app.state.call_tokens.add(token)
    voice_attr = f" voice={quoteattr(character.voice)}" if character.voice else ""
    twiml = f"""<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Connect>
    <ConversationRelay url={quoteattr(f"wss://{host}/ws")} welcomeGreeting={quoteattr(character.greeting)}{voice_attr}>
      <Parameter name="character" value={quoteattr(character.id)} />
      <Parameter name="token" value={quoteattr(token)} />
    </ConversationRelay>
  </Connect>
</Response>"""
    return Response(content=twiml, media_type="application/xml")


@app.websocket("/ws")
async def relay(ws: WebSocket) -> None:
    await ws.accept()
    session: CallSession | None = None
    reply: asyncio.Task | None = None

    async def send_text(chunk: str, last: bool = False) -> None:
        await ws.send_text(json.dumps({"type": "text", "token": chunk, "last": last}))

    async def run_reply(text: str) -> None:
        try:
            await session.respond(text, send_text)
        except asyncio.CancelledError:
            raise
        except Exception:
            log.exception("reply failed")
        await send_text("", last=True)

    async def stop_reply() -> None:
        nonlocal reply
        if reply and not reply.done():
            reply.cancel()
            await asyncio.gather(reply, return_exceptions=True)
        reply = None

    try:
        while True:
            message = json.loads(await ws.receive_text())
            kind = message.get("type")

            if kind == "setup":
                params = message.get("customParameters") or {}
                token = params.get("token", "")
                if token not in app.state.call_tokens:
                    log.warning("rejected websocket without a valid call token")
                    await ws.close(code=1008)
                    return
                app.state.call_tokens.discard(token)
                character = CHARACTERS.get(params.get("character", ""), TONY)
                session = CallSession(character, get_llm())
                log.info("call %s started with %s", message.get("callSid"), character.name)

            elif session is None:
                continue

            elif kind == "prompt" and message.get("last", True):
                await stop_reply()
                reply = asyncio.create_task(run_reply(message.get("voicePrompt", "")))

            elif kind == "interrupt":
                await stop_reply()
                session.interrupted(message.get("utteranceUntilInterrupt", ""))

            elif kind == "error":
                log.error("ConversationRelay error: %s", message.get("description"))
    except WebSocketDisconnect:
        pass
    finally:
        await stop_reply()
        if session and session.first_token_ms:
            log.info("call ended; first token ms per turn: %s", session.first_token_ms)
