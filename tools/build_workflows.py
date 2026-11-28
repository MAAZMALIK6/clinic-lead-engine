"""Builds importable n8n workflow JSON from n8n/src/*.js and config.json (or config.example.json).

Usage:  python tools/build_workflows.py
Output: n8n/workflows/0X_*.json  (import these in n8n: Workflows > Import from file)
"""

import json
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "n8n" / "src"
OUT = ROOT / "n8n" / "workflows"
# Your private settings live in config.json (gitignored); fall back to the committed example.
CONFIG_PATH = ROOT / "config.json" if (ROOT / "config.json").exists() else ROOT / "config.example.json"
CONFIG = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
MAIL_HELPERS = (SRC / "_mail_helpers.js").read_text(encoding="utf-8")

# Credential ids/names from your n8n (config.json → CREDENTIALS), so imports arrive already connected.
CREDS = CONFIG.pop("CREDENTIALS", {})


def cred(kind, fallback_name):
    return {kind: CREDS.get(kind, {"id": "", "name": fallback_name})}


SHEETS_CRED = cred("googleSheetsOAuth2Api", "Google Sheets account")
GMAIL_CRED = cred("gmailOAuth2", "Gmail account")
GEMINI_CRED = cred("googlePalmApi", "Google Gemini(PaLM) Api account")

SHEET_ID_EXPR = "={{ $('Config').first().json.SHEET_ID }}"
GEMINI_URL = "=https://generativelanguage.googleapis.com/v1beta/models/{{ $('Config').first().json.GEMINI_MODEL }}:generateContent"


class Workflow:
    def __init__(self, name):
        self.name = name
        self.nodes = []
        self.connections = {}

    def add(self, name, type_, version, params, pos, **extra):
        node = {
            "parameters": params,
            "id": str(uuid.uuid4()),
            "name": name,
            "type": type_,
            "typeVersion": version,
            "position": list(pos),
        }
        node.update(extra)
        self.nodes.append(node)
        return name

    def link(self, src, dst, output=0):
        outs = self.connections.setdefault(src, {"main": []})["main"]
        while len(outs) <= output:
            outs.append([])
        outs[output].append({"node": dst, "type": "main", "index": 0})

    def chain(self, *names):
        for a, b in zip(names, names[1:]):
            self.link(a, b)

    def save(self, filename):
        data = {
            # Fixed id (e.g. LeadEngineWf0100) so re-importing updates the workflow instead of duplicating it.
            "id": f"LeadEngineWf{filename[:2]}00",
            "name": self.name,
            "nodes": self.nodes,
            "connections": self.connections,
            "settings": {"executionOrder": "v1", "timezone": CONFIG.get("TIMEZONE", "UTC")},
        }
        path = OUT / filename
        path.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")
        print(f"wrote {path.relative_to(ROOT)}  ({len(self.nodes)} nodes)")


# ---------- node helpers ----------

def triggers(wf, cron):
    wf.add("Run Manually", "n8n-nodes-base.manualTrigger", 1, {}, (0, 0))
    wf.add(
        "Schedule",
        "n8n-nodes-base.scheduleTrigger",
        1.2,
        {"rule": {"interval": [{"field": "cronExpression", "expression": cron}]}},
        (0, 200),
    )
    config(wf, (240, 100))
    wf.link("Run Manually", "Config")
    wf.link("Schedule", "Config")


def config(wf, pos):
    assignments = []
    for key, value in CONFIG.items():
        kind = "boolean" if isinstance(value, bool) else "number" if isinstance(value, (int, float)) else "string"
        assignments.append({"id": str(uuid.uuid4()), "name": key, "value": value, "type": kind})
    wf.add(
        "Config",
        "n8n-nodes-base.set",
        3.4,
        {"mode": "manual", "assignments": {"assignments": assignments}, "options": {}},
        pos,
    )


def code(wf, name, src, pos, mail=False, **extra):
    js = (SRC / src).read_text(encoding="utf-8")
    if mail:
        js = MAIL_HELPERS + "\n" + js
    return wf.add(name, "n8n-nodes-base.code", 2, {"jsCode": js}, pos, **extra)


def sheet_read(wf, name, tab, pos):
    return wf.add(
        name,
        "n8n-nodes-base.googleSheets",
        4.5,
        {
            "operation": "read",
            "documentId": {"__rl": True, "value": SHEET_ID_EXPR, "mode": "id"},
            "sheetName": {"__rl": True, "value": tab, "mode": "name"},
            "options": {},
        },
        pos,
        credentials=SHEETS_CRED,
        executeOnce=True,
        alwaysOutputData=True,
    )


def sheet_write(wf, name, tab, operation, pos, match="id"):
    params = {
        "operation": operation,
        "documentId": {"__rl": True, "value": SHEET_ID_EXPR, "mode": "id"},
        "sheetName": {"__rl": True, "value": tab, "mode": "name"},
        "columns": {"mappingMode": "autoMapInputData", "value": {}, "matchingColumns": [match], "schema": []},
        "options": {"cellFormat": "RAW"},
    }
    if operation == "append":
        params["columns"]["matchingColumns"] = []
    return wf.add(name, "n8n-nodes-base.googleSheets", 4.5, params, pos, credentials=SHEETS_CRED)


def gmail_post(wf, name, pos, url="={{ $json.endpoint }}", interval=1500):
    return wf.add(
        name,
        "n8n-nodes-base.httpRequest",
        4.2,
        {
            "method": "POST",
            "url": url,
            "authentication": "predefinedCredentialType",
            "nodeCredentialType": "gmailOAuth2",
            "sendBody": True,
            "specifyBody": "json",
            "jsonBody": "={{ JSON.stringify($json.request) }}",
            "options": {"batching": {"batch": {"batchSize": 1, "batchInterval": interval}}, "timeout": 30000},
        },
        pos,
        credentials=GMAIL_CRED,
        onError="continueRegularOutput",
    )


def gmail_send_self(wf, name, pos):
    return gmail_post(wf, name, pos, url="https://gmail.googleapis.com/gmail/v1/users/me/messages/send")


def gemini(wf, name, pos, model_key="GEMINI_MODEL"):
    return wf.add(
        name,
        "n8n-nodes-base.httpRequest",
        4.2,
        {
            "method": "POST",
            "url": GEMINI_URL.replace("GEMINI_MODEL", model_key),
            "authentication": "predefinedCredentialType",
            "nodeCredentialType": "googlePalmApi",
            "sendBody": True,
            "specifyBody": "json",
            "jsonBody": "={{ JSON.stringify($json.gemini_body) }}",
            # Free tier allows roughly 10 requests a minute.
            "options": {"batching": {"batch": {"batchSize": 1, "batchInterval": 7000}}, "timeout": 60000},
        },
        pos,
        credentials=GEMINI_CRED,
        onError="continueRegularOutput",
        retryOnFail=True,
        maxTries=3,
        waitBetweenTries=5000,
    )


def x(col):
    return 240 * col


# ---------- workflows ----------

def wf01():
    wf = Workflow("Lead Engine 01 · Source clinics from OpenStreetMap")
    triggers(wf, "0 7,13 * * 1-5")
    sheet_read(wf, "Read Leads", "Leads", (x(2), 100))
    sheet_read(wf, "Read Targets", "Targets", (x(3), 100))
    code(wf, "Pick Targets", "01_pick_targets.js", (x(4), 100))
    osm_text = {"response": {"response": {"responseFormat": "text", "outputPropertyName": "data"}}}
    wf.add(
        "Find City (Nominatim)",
        "n8n-nodes-base.httpRequest",
        4.2,
        {
            "url": "=https://nominatim.openstreetmap.org/search?format=json&limit=1&featureType=settlement&accept-language=en&q={{ encodeURIComponent($json.city + ', ' + $json.country) }}",
            "sendHeaders": True,
            "headerParameters": {"parameters": [{"name": "User-Agent", "value": "={{ $('Config').first().json.OSM_USER_AGENT }}"}]},
            # Nominatim allows one request a second.
            "options": {"batching": {"batch": {"batchSize": 1, "batchInterval": 1500}}, "timeout": 30000, **osm_text},
        },
        (x(5), 100),
        onError="continueRegularOutput",
    )
    code(wf, "Build Overpass Query", "01_build_overpass.js", (x(6), 100))
    wf.add(
        "Search OpenStreetMap",
        "n8n-nodes-base.httpRequest",
        4.2,
        {
            "method": "POST",
            "url": "https://overpass-api.de/api/interpreter",
            "sendHeaders": True,
            "headerParameters": {"parameters": [{"name": "User-Agent", "value": "={{ $('Config').first().json.OSM_USER_AGENT }}"}]},
            "sendBody": True,
            "contentType": "form-urlencoded",
            "bodyParameters": {"parameters": [{"name": "data", "value": "={{ $json.overpass_query }}"}]},
            # Overpass is a free shared server: one query at a time, spaced out, retried if busy.
            "options": {"batching": {"batch": {"batchSize": 1, "batchInterval": 15000}}, "timeout": 180000, **osm_text},
        },
        (x(7), 100),
        onError="continueRegularOutput",
        retryOnFail=True,
        maxTries=3,
        waitBetweenTries=5000,
    )
    code(wf, "Normalize Leads", "01_normalize_leads.js", (x(8), 0))
    sheet_write(wf, "Append Leads", "Leads", "append", (x(9), 0))
    code(wf, "Target Stats", "01_target_stats.js", (x(8), 220))
    sheet_write(wf, "Update Targets", "Targets", "update", (x(9), 220), match="query")
    wf.chain("Config", "Read Leads", "Read Targets", "Pick Targets", "Find City (Nominatim)", "Build Overpass Query",
             "Search OpenStreetMap", "Normalize Leads", "Append Leads")
    wf.chain("Search OpenStreetMap", "Target Stats", "Update Targets")
    wf.save("01_source_leads.json")


def wf02():
    wf = Workflow("Lead Engine 02 · Enrich websites (email, booking, chat, pain)")
    triggers(wf, "30 7,12,17 * * 1-5")
    sheet_read(wf, "Read Leads", "Leads", (x(2), 100))
    code(wf, "Scrape & Detect", "02_enrich.js", (x(3), 100))
    sheet_write(wf, "Update Leads", "Leads", "update", (x(4), 100))
    wf.chain("Config", "Read Leads", "Scrape & Detect", "Update Leads")
    wf.save("02_enrich_leads.json")


def wf03():
    wf = Workflow("Lead Engine 03 · Qualify & personalize with Gemini")
    triggers(wf, "0 8,14 * * 1-5")
    sheet_read(wf, "Read Leads", "Leads", (x(2), 100))
    code(wf, "Build Prompts", "03_build_prompts.js", (x(3), 100))
    gemini(wf, "Gemini", (x(4), 100))
    code(wf, "Retry Failed", "03_retry_failed.js", (x(5), 100))
    gemini(wf, "Gemini Fallback Model", (x(6), 100), model_key="GEMINI_FALLBACK_MODEL")
    code(wf, "Score & Gate", "03_parse_scores.js", (x(7), 100), mail=True)
    sheet_write(wf, "Update Leads", "Leads", "update", (x(8), 100))
    wf.chain("Config", "Read Leads", "Build Prompts", "Gemini", "Retry Failed", "Gemini Fallback Model",
             "Score & Gate", "Update Leads")
    wf.save("03_qualify_personalize.json")


def wf04():
    wf = Workflow("Lead Engine 04 · Create Gmail drafts (daily cap)")
    triggers(wf, "30 8 * * 1-5")
    sheet_read(wf, "Read Leads", "Leads", (x(2), 100))
    code(wf, "Build Emails", "04_build_emails.js", (x(3), 100), mail=True)
    gmail_post(
        wf, "Gmail Draft or Send", (x(4), 100),
        interval="={{ $('Config').first().json.AUTO_SEND ? 90000 : 1500 }}",
    )
    code(wf, "Mark Drafted", "04_mark_drafted.js", (x(5), 100), mail=True)
    sheet_write(wf, "Update Leads", "Leads", "update", (x(6), 100))
    wf.chain("Config", "Read Leads", "Build Emails", "Gmail Draft or Send", "Mark Drafted", "Update Leads")
    wf.save("04_outreach_drafts.json")


def wf05():
    wf = Workflow("Lead Engine 05 · Track replies & follow-ups")
    triggers(wf, "0 9 * * *")
    sheet_read(wf, "Read Leads", "Leads", (x(2), 100))
    code(wf, "Select Active", "05_select_active.js", (x(3), 100))
    wf.add(
        "Get Thread",
        "n8n-nodes-base.httpRequest",
        4.2,
        {
            "url": "=https://gmail.googleapis.com/gmail/v1/users/me/threads/{{ $json.thread_id }}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Message-ID",
            "authentication": "predefinedCredentialType",
            "nodeCredentialType": "gmailOAuth2",
            "options": {"batching": {"batch": {"batchSize": 5, "batchInterval": 500}}, "timeout": 30000},
        },
        (x(4), 100),
        credentials=GMAIL_CRED,
        onError="continueRegularOutput",
    )
    code(wf, "Analyze Threads", "05_analyze_threads.js", (x(5), 100), mail=True)
    code(wf, "Follow-ups Only", "05_followups_only.js", (x(6), -100))
    gmail_post(
        wf, "Gmail Follow-up", (x(7), -100),
        interval="={{ $('Config').first().json.AUTO_SEND ? 90000 : 1500 }}",
    )
    code(wf, "Merge Follow-ups", "05_merge_followups.js", (x(8), -100), mail=True)
    sheet_write(wf, "Update Follow-ups", "Leads", "update", (x(9), -100))
    code(wf, "Status Only", "05_status_only.js", (x(6), 100))
    sheet_write(wf, "Update Statuses", "Leads", "update", (x(7), 100))
    code(wf, "Reply Alert", "05_reply_alert.js", (x(6), 300), mail=True)
    gmail_send_self(wf, "Email Me Replies", (x(7), 300))
    wf.chain("Config", "Read Leads", "Select Active", "Get Thread", "Analyze Threads")
    wf.chain("Analyze Threads", "Follow-ups Only", "Gmail Follow-up", "Merge Follow-ups", "Update Follow-ups")
    wf.chain("Analyze Threads", "Status Only", "Update Statuses")
    wf.chain("Analyze Threads", "Reply Alert", "Email Me Replies")
    wf.save("05_followups_replies.json")


def wf06():
    wf = Workflow("Lead Engine 06 · Community monitor (Reddit + HN)")
    triggers(wf, "0 */2 * * *")
    sheet_read(wf, "Read Community", "Community", (x(2), 100))
    code(wf, "Build Requests", "06_build_requests.js", (x(3), 100))
    wf.add(
        "Fetch Posts",
        "n8n-nodes-base.httpRequest",
        4.2,
        {
            "url": "={{ $json.url }}",
            "sendHeaders": True,
            "headerParameters": {"parameters": [{"name": "User-Agent", "value": "={{ $('Config').first().json.REDDIT_USER_AGENT }}"}]},
            # Reddit rate-limits anonymous feeds hard, so space requests out.
            "options": {
                "batching": {"batch": {"batchSize": 1, "batchInterval": 10000}},
                "response": {"response": {"responseFormat": "text", "outputPropertyName": "data"}},
                "timeout": 30000,
            },
        },
        (x(4), 100),
        onError="continueRegularOutput",
    )
    code(wf, "Normalize Posts", "06_normalize_posts.js", (x(5), 100))
    code(wf, "Build Reply Prompts", "06_build_reply_prompts.js", (x(6), 100))
    gemini(wf, "Gemini Reply", (x(7), 100))
    code(wf, "Finalize Posts", "06_finalize_posts.js", (x(8), 100))
    sheet_write(wf, "Append Community", "Community", "append", (x(9), 0))
    code(wf, "Hot Post Alert", "06_community_alert.js", (x(9), 220), mail=True)
    gmail_send_self(wf, "Email Me Hot Posts", (x(10), 220))
    wf.chain("Config", "Read Community", "Build Requests", "Fetch Posts", "Normalize Posts",
             "Build Reply Prompts", "Gemini Reply", "Finalize Posts", "Append Community")
    wf.chain("Finalize Posts", "Hot Post Alert", "Email Me Hot Posts")
    wf.save("06_community_monitor.json")


def wf07():
    wf = Workflow("Lead Engine 07 · Morning digest")
    triggers(wf, "45 9 * * 1-6")
    sheet_read(wf, "Read Leads", "Leads", (x(2), 100))
    sheet_read(wf, "Read Community", "Community", (x(3), 100))
    code(wf, "Build Digest", "07_build_digest.js", (x(4), 100), mail=True, executeOnce=True)
    gmail_send_self(wf, "Email Digest", (x(5), 100))
    wf.chain("Config", "Read Leads", "Read Community", "Build Digest", "Email Digest")
    wf.save("07_daily_digest.json")


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    for build in (wf01, wf02, wf03, wf04, wf05, wf06, wf07):
        build()
