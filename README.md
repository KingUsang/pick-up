# Pick Up

A phone number you call to practice phone calls with funny, unpredictable AI characters.
Built for the Twilio Voice AI Hackathon (Track 2: The Voice-First NPC).

**Status:** early. One character (Tony, a pizza shop owner having the worst day of his life).

## How it works

Twilio ConversationRelay turns the caller's speech into text and sends it to this server over a
WebSocket. The server streams back the character's reply from the AI model, and Twilio speaks it.

| File | What it does |
| --- | --- |
| `app/main.py` | Twilio webhook and the live call WebSocket |
| `app/session.py` | One call: transcript, replies, interruptions, failures |
| `app/characters.py` | The cast |
| `app/llm.py` | AI model streaming (OpenRouter, Gemini or any OpenAI-compatible API) |
| `sim/chat.py` | Talk to a character in the terminal |

## Run it

```bash
python3 -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env   # then fill it in
```

Set `LLM_API_KEY` in `.env` to a free [OpenRouter key](https://openrouter.ai/keys).
Conversations may be used by the AI provider to improve its models on free plans.

Chat in the terminal, no phone needed:

```bash
python -m sim.chat
```

Run the phone server, then point your Twilio number's voice webhook at `https://<PUBLIC_HOST>/voice` (POST):

```bash
uvicorn app.main:app --port 8000
```

Tests (no API key needed):

```bash
pytest
```
