# Clinic Lead Engine

An n8n outbound system that finds dental clinics and med spas (US/CA, UK/IE, GCC, ANZ), researches each one, writes personalised outreach with Gemini, saves it as Gmail **drafts for a human to review**, tracks replies and follow-ups, and sends a to-do digest every morning. It runs entirely on free tiers.

```
Targets tab ──► 01 Source (OpenStreetMap) ──► 02 Enrich (website + signals) ──► 03 Qualify & write (Gemini)
                                                                                    │
     07 Morning digest ◄── 05 Replies & follow-ups ◄── human hits Send ◄── 04 Gmail drafts (25/day)
                                     ▲
06 Community monitor (Reddit + HN) ──┘ (also in digest)
```

| Workflow | Schedule (PKT) | What it does |
|---|---|---|
| 01 Source | 07:00 + 13:00 Mon–Fri | Searches OpenStreetMap (Nominatim + Overpass, no key) for 2 target cities per run. Skips chains, duplicates and clinics with no website. |
| 02 Enrich | 07:30, 12:30, 17:30 Mon–Fri | Visits each website for emails (including obfuscated and Cloudflare-hidden ones) and detects online booking, chat widgets and WhatsApp links. |
| 03 Qualify | 08:00 + 14:00 Mon–Fri | Gemini scores each lead, with an automatic fallback model when the primary is overloaded. It picks the best-fit demo and writes the email, LinkedIn note and Loom script. Only leads scoring 60+ go forward. |
| 04 Drafts | 08:30 Mon–Fri | Creates up to 25 Gmail drafts, best leads first. Nothing is sent automatically. |
| 05 Follow-ups | 09:00 daily | Reads each Gmail thread, detects sent / replied / opted out / bounced, drafts day 3, 7 and 14 follow-ups in the same thread, and alerts on replies. |
| 06 Community | every 2h | Finds Reddit and HN posts asking for n8n, chatbot, WhatsApp or AI-receptionist help, and drafts a helpful reply. |
| 07 Digest | 09:45 Mon–Sat | One email covering replies to answer, drafts to send, LinkedIn touches, Looms to record, community threads and funnel stats. |

## Engineering notes
- **Code nodes are real source files.** All JavaScript logic lives in `n8n/src/*.js`. `tools/build_workflows.py` assembles the importable workflow JSON from that source plus your config, so logic is diffable and reviewable instead of buried in n8n's UI.
- **Tested.** `tools/tests/test_code_nodes.js` runs every Code node against fake OSM results, web pages and Gmail threads. Covered: email de-obfuscation, scoring, MIME drafting, thread-state detection and digest rendering.
- **Fails soft.** Overpass "at capacity" errors retry on the next run, Gemini overload switches to a fallback model, and per-lead errors never stop a batch.
- **Compliant by default.** Drafts only (`AUTO_SEND=false`), a 25/day cap, plain text with no tracking pixels, an opt-out line and postal address in every email, and automatic opt-out and bounce suppression.

## Folder map
```
config.example.json      ← copy to config.json (gitignored) and fill in: sheet ID, email, address, caps
crm/                     ← CSV headers that become the Google Sheet tabs (Leads, Targets, Community)
n8n/workflows/*.json     ← import these into n8n (built from the example config; rebuild after editing yours)
n8n/src/*.js             ← the Code-node logic (edit here, then rebuild)
tools/build_workflows.py ← rebuilds n8n/workflows from config + src
tools/tests/             ← tests for all Code nodes:  node tools/tests/test_code_nodes.js
docker-compose.yml       ← runs n8n locally
```

Demo walkthroughs: https://maazmalik6.github.io/#work

---

## Setup (about 60–90 minutes, once)

### 1. Run n8n
If you already have an n8n instance (cloud or self-hosted), use that. Otherwise start Docker Desktop and run:
```bash
docker compose up -d
```
Open http://localhost:5678 and create your owner account.
> n8n only runs while your PC is on. Keep it on during the morning schedule, or change the cron times in `tools/build_workflows.py` to hours when it is. Later you can move it to a small always-on server.

### 2. Create the Google Sheet
1. Make a new Google Sheet called **Clinic Lead Engine**.
2. **File → Import → Upload** `crm/Leads.csv` → *Insert new sheet(s)*. Repeat for `crm/Targets.csv` and `crm/Community.csv`. Delete the empty "Sheet1".
3. Check the tab names are exactly `Leads`, `Targets`, `Community`.
4. Copy the sheet ID from the URL (`docs.google.com/spreadsheets/d/`**`THIS_PART`**`/edit`).

### 3. Google Cloud (free, no billing needed): Gmail + Sheets
1. Go to https://console.cloud.google.com → create a project, e.g. "lead-engine".
2. **APIs & Services → Library** → enable **Gmail API**, **Google Sheets API**, **Google Drive API**.
3. **OAuth consent screen** → External → add your Gmail as a test user. If you have a privacy-policy page, add it under Branding and click **Publish app** so Google stops logging n8n out every 7 days. Otherwise leave it in Testing and reconnect the two Google credentials in n8n once a week. Google shows an "unverified app" warning when you sign in. That's fine for your own use: click *Advanced → Continue*.
4. **Credentials → Create credentials → OAuth client ID** → *Web application* → Authorised redirect URI: `http://localhost:5678/rest/oauth2-credential/callback` (plus your n8n's public URL version if it has one). Copy the client ID and secret.

### 3b. Clinic search: OpenStreetMap (nothing to set up)
Workflow 01 looks up each target city with Nominatim and lists dentists / aesthetics clinics inside it with the Overpass API. Both are free and need no account or key. Things to know:
- OpenStreetMap has no Google reviews, so personalisation leans on what each clinic's website shows (no online booking, no chat, WhatsApp link).
- The free Overpass server sometimes answers "at capacity". A city that fails is simply retried on the next run (workflow 01 runs twice a day).
- Coverage varies by city: Austin returned 172 dentists, Tampa 49. Add more cities to the Targets tab if one runs dry.

### 4. Gemini API key (free)
https://aistudio.google.com → **Get API key**. The free tier is enough. Workflow 03 paces itself to about 8 requests a minute. If `gemini-2.5-flash` is ever retired, change `GEMINI_MODEL` in your `config.json` to the current Flash model.

### 5. Create the credentials in n8n (names must match exactly)

> **Connect Google credentials from n8n opened at its public (ngrok) address, not localhost.** Google sends the sign-in back to that address, and n8n rejects it if you're signed in somewhere else. Free ngrok also shows a "You are about to visit" page the first time; click *Visit Site* once in that browser.

Then put each credential's id and name under `CREDENTIALS` in `config.json` so imported workflows arrive already connected.
In n8n: **Overview → Credentials → Create**:

| Name | Type | Fields |
|---|---|---|
| `Google Sheets account` | Google Sheets OAuth2 API | Client ID + secret from step 3.4 → Sign in with Google |
| `Gmail account` | Gmail OAuth2 API | Same client ID + secret → Sign in (the Gmail you'll send from) |
| `Google Gemini(PaLM) Api account` | Google Gemini(PaLM) API | Your Gemini API key |

### 6. Fill in config and build the workflows
Copy `config.example.json` to `config.json`, then edit it:
- `SHEET_ID`: from step 2
- `ALERT_EMAIL`: where digests and reply alerts go (your own email)
- `POSTAL_ADDRESS`: a real postal address (US cold-email law requires one, and a business address or PO box is fine)
- Leave the rest for now (`DAILY_CAP` 25, `AUTO_SEND` false)

Then rebuild:
```bash
python tools/build_workflows.py
```

### 7. Import into n8n
**Workflows → ⋯ (top right) → Import from File** → import each file in `n8n/workflows/` (01 to 07). In each workflow, open any node with a red warning triangle and select the matching credential from step 5, then **Save**.

---

## First run: test before going live
Do these by hand with **Execute workflow** in n8n, in order:

1. **01 Source.** Set `active = no` on all but one target in the Targets tab to start small. Run it. ✅ About 15–20 rows appear in `Leads` with status `new`.
2. **02 Enrich.** Run it. ✅ Most rows go to `enriched` (email found) or `no_email`. Spot-check 3 websites by hand: is the email right, and is the booking/chat detection right?
3. **03 Qualify.** Run it. ✅ Rows get a score, angle and email copy. **Read 5 emails carefully.** Anything wrong about the clinic? Fix the prompt in `n8n/src/03_build_prompts.js` and rebuild.
4. **04 Drafts.** Temporarily set `DAILY_CAP` to 2 in the workflow's Config node, then run. ✅ 2 drafts appear in Gmail. Change one draft's "To" to your own second address and send it to see how it lands (inbox or spam?).
5. **05 Follow-ups.** Reply "sounds good" to that test email from your second address, then run 05. ✅ That lead becomes `replied` and you get an alert email. Reply "no thanks" to another and it becomes `opt_out`.
6. **06 Community and 07 Digest.** Run them. ✅ The Community tab fills and the digest lands in your inbox.

Then set all targets back to `active = yes`, restore `DAILY_CAP`, and toggle every workflow to **Active** so the schedules run.

## Daily use
Read the digest, answer replies, send drafts, do 10 LinkedIn touches, record 2–3 Looms, and answer a couple of community threads. About 90 minutes.

Sheet columns you edit by hand:
- `status`: set `call` when a call is booked, then `won` or `lost`.
- `linkedin_done` / `loom_done`: put `yes` once done (keeps them out of tomorrow's digest).
- Community tab `status`: `done` once you've replied.
- Targets tab: add cities, or set `active = no` on ones that don't reply.

## Changing things
- **Copy and prompts:** `n8n/src/03_build_prompts.js` (first email), `n8n/src/05_analyze_threads.js` (follow-ups). Then `python tools/build_workflows.py`, then re-import (or paste the code into the Code node).
- **Schedules:** cron strings in `tools/build_workflows.py`.
- **After editing any `src` file:** `node tools/tests/test_code_nodes.js` should print `ALL TESTS PASSED`.
- **Re-importing switches workflows off.** After importing updated JSON, open each workflow and click **Publish** again (or check with `docker exec n8n-local-n8n-1 n8n list:workflow --active=true`).

## Guardrails (already built in)
- Drafts only by default. Nothing is sent without you, until you deliberately set `AUTO_SEND` to true.
- 25 new emails a day max. Plain text, no tracking pixels, opt-out line and postal address in every email.
- Anyone who replies "no / stop / unsubscribe / not interested" is marked `opt_out` and never emailed again. Bounces are marked `bounced`.
- No cold WhatsApp (gets numbers banned) and no LinkedIn automation (gets accounts restricted).
- The AI is told never to claim clients or results you don't have.

## License
MIT
