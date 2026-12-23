# Atliepa

Local voice conversation demo on OpenAI's Live API (`gpt-live-1.2`). Needs Node.js 22 or newer.

**Start:** `npm start` in this folder, then open http://localhost:4310
**Stop:** Ctrl+C, or `npm stop` from any terminal in this folder. A running conversation is ended first.

First time only: run `npm install`, copy `.env.example` to `.env`, and put your OpenAI key after `OPENAI_API_KEY=`.

- `npm test` checks the server against a simulated OpenAI and costs nothing.
- `data/ledger.json` holds the cumulative cost and budget settings. Deleting it resets the total to zero.
- Transcripts and audio are never saved. Your instructions and settings stay in the browser.
- The model and its price are in `config.js`. The Live API code is in `live.js`.
- Before running it on a remote server, add HTTPS and a login in front. The app has neither, and anyone who can open it can spend the budget. `HOST` and `PORT` set the address.
