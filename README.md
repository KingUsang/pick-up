# Pick Up

A courtroom in your phone. Report a petty argument, and an AI judge brings the other person onto the
call, hears you both, and gives a verdict.
Built for the Twilio Voice AI Hackathon (Track 2: The Voice-First NPC).

**Status:** early. The phone court runs in the browser. The phone server below still plays an earlier
character (Tony, a pizza shop owner) and will become the court's real group call.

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

## The phone court, in a browser

`web/` is the court itself, playable without a phone number. Judge Mama Bisi hears a petty case out
loud: sue someone and she calls them in, or answer a charge against you.

| File | What it does |
| --- | --- |
| `web/index.html`, `web/mic.js` | The call: microphone, voices, interruptions, verdict card |
| `web/api/court.js` | One moment in court, streamed line by line with its voices |
| `web/api/ear.js` | A short-lived pass so the browser can stream its microphone to AssemblyAI |
| `web/lib/cast.js` | Who is in court and what the judge may do. No scripted lines |
| `web/lib/events.js` | The form the AI fills in, read as it streams |
| `web/lib/services.js` | Gemini, Deepgram and AssemblyAI, including what happens when a model stalls |

It needs `GEMINI_API_KEY` (thinking), `DEEPGRAM_API_KEY` (voices), `ASSEMBLYAI_API_KEY` (listening) and
`ACCESS_CODE`, which visitors must enter. To run it locally:

```bash
cd web && ACCESS_CODE=test GEMINI_API_KEY=your-key DEEPGRAM_API_KEY=your-key ASSEMBLYAI_API_KEY=your-key npm run dev
```
