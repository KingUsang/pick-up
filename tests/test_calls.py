"""The full call path with a fake model: TwiML, WebSocket protocol, interruptions, failures."""

import asyncio
import json
import re

import pytest
from fastapi.testclient import TestClient

from app.characters import TONY
from app.llm import ChatLLM
from app.main import app
from app.session import FALLBACK_LINE, CallSession


class FakeLLM:
    """Streams a canned reply word by word; can hang after a few words or fail."""

    def __init__(self, reply="Two pizzas, got it.", hang_after=None, error=None):
        self.reply, self.hang_after, self.error = reply, hang_after, error
        self.calls = []

    async def stream(self, system, messages, on_text):
        self.calls.append([dict(m) for m in messages])
        if self.error:
            raise self.error
        for i, word in enumerate(self.reply.split()):
            if self.hang_after == i:
                await asyncio.sleep(3600)
            await on_text(word + " ")
        return self.reply


@pytest.fixture
def client():
    app.state.llm = FakeLLM()
    yield TestClient(app)
    app.state.llm = None


def start_call(client):
    twiml = client.post("/voice", data={"CallSid": "CA1"}).text
    assert "<ConversationRelay" in twiml and 'url="wss://' in twiml
    return re.search(r'name="token" value="([^"]+)"', twiml).group(1)


def setup_message(token):
    return json.dumps({"type": "setup", "callSid": "CA1", "customParameters": {"character": "tony", "token": token}})


def read_reply(ws):
    text = ""
    while True:
        msg = json.loads(ws.receive_text())
        assert msg["type"] == "text"
        text += msg["token"]
        if msg["last"]:
            return text


def test_call_round_trip(client):
    token = start_call(client)
    with client.websocket_connect("/ws") as ws:
        ws.send_text(setup_message(token))
        ws.send_text(json.dumps({"type": "prompt", "voicePrompt": "Two pizzas please", "last": True}))
        assert read_reply(ws).strip() == "Two pizzas, got it."
    history = app.state.llm.calls[0]
    assert history[1] == {"role": "assistant", "content": TONY.greeting}
    assert history[-1] == {"role": "user", "content": "Two pizzas please"}


def test_websocket_without_token_is_rejected(client):
    with client.websocket_connect("/ws") as ws:
        ws.send_text(setup_message("made-up"))
        with pytest.raises(Exception):
            ws.receive_text()


async def test_interrupt_mid_generation_keeps_only_what_was_heard():
    llm = FakeLLM(hang_after=2)
    session = CallSession(TONY, llm)
    heard = []

    async def send(chunk):
        heard.append(chunk)

    task = asyncio.create_task(session.respond("Hi", send))
    while len(heard) < 2:
        await asyncio.sleep(0)
    task.cancel()
    await asyncio.gather(task, return_exceptions=True)
    session.interrupted("Two pizzas,")
    assert session.messages[-1] == {"role": "assistant", "content": "Two pizzas,"}


async def test_interrupt_after_generation_does_not_rewrite_history():
    session = CallSession(TONY, FakeLLM())

    async def send(chunk):
        pass

    await session.respond("Hi", send)
    before = list(session.messages)
    session.interrupted("Two pizzas,")
    assert session.messages == before
    await session.respond("Wait, three", send)
    assert session.messages[: len(before)] == before
    assert 'cut off after saying: "Two pizzas,"' in session.messages[len(before)]["content"]


async def test_model_failure_is_covered_in_character():
    session = CallSession(TONY, FakeLLM(error=RuntimeError("boom")))
    said = []

    async def send(chunk):
        said.append(chunk)

    with pytest.raises(RuntimeError):
        await session.respond("Hi", send)
    assert said == [FALLBACK_LINE]


async def test_empty_reply_never_leaves_silence():
    session = CallSession(TONY, FakeLLM(reply=""))
    said = []

    async def send(chunk):
        said.append(chunk)

    await session.respond("Hi", send)
    assert said == [FALLBACK_LINE]


async def test_chat_llm_streams_from_an_openai_compatible_server():
    """Real HTTP against a local stub, covering request shape and stream parsing."""
    seen = {}

    async def handle(reader, writer):
        head = (await reader.readuntil(b"\r\n\r\n")).decode()
        length = int(re.search(r"content-length: (\d+)", head, re.I).group(1))
        seen.update(json.loads(await reader.readexactly(length)))
        writer.write(b"HTTP/1.1 200 OK\r\ncontent-type: text/event-stream\r\nconnection: close\r\n\r\n")
        for text in ("Tony's ", "Pizza!"):
            chunk = {"id": "1", "object": "chat.completion.chunk", "created": 0, "model": "m",
                     "choices": [{"index": 0, "delta": {"content": text}, "finish_reason": None}]}
            writer.write(f"data: {json.dumps(chunk)}\n\n".encode())
        writer.write(b"data: [DONE]\n\n")
        await writer.drain()
        writer.close()

    server = await asyncio.start_server(handle, "127.0.0.1", 0)
    port = server.sockets[0].getsockname()[1]
    said = []

    async def send(chunk):
        said.append(chunk)

    async with server:
        llm = ChatLLM(f"http://127.0.0.1:{port}/v1", "k", ["m"])
        reply = await llm.stream("Be Tony", [{"role": "user", "content": "Hi"}], send)
    assert reply == "Tony's Pizza!" and said == ["Tony's ", "Pizza!"]
    assert seen["messages"][0] == {"role": "system", "content": "Be Tony"}
