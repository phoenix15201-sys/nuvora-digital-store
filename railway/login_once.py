"""Run privately on a PC, once per Smile login. No Google passwords or cookies uploaded."""
import getpass,json,re
from urllib.request import Request,urlopen
from playwright.sync_api import sync_playwright
from runner import clean_state,PAGE
url=input("Railway HTTPS domain (no trailing slash): ").strip().rstrip("/")
if not re.fullmatch(r"https://[a-z0-9-]+\.up\.railway\.app",url):raise SystemExit("Wrong Railway URL")
key=getpass.getpass("NV_RAIL_KEY: ").strip()
if not re.fullmatch(r"[a-f0-9]{64}",key):raise SystemExit("Wrong key")
with sync_playwright() as pw:
    browser=pw.chromium.launch(headless=False)
    ctx=browser.new_context()
    page=ctx.new_page();page.goto(PAGE)
    input("Sign in to your Smile.One account in the browser, return to Mobile Legends, then press Enter here. Never enter payment details. ")
    state=clean_state(ctx.storage_state())
    req=Request(url+"/session",json.dumps(state).encode(),headers={"Authorization":"Bearer "+key,"Content-Type":"application/json"})
    with urlopen(req,timeout=45) as r:
        if not json.load(r).get("ok"):raise SystemExit("Upload refused")
    browser.close()
print("Smile-only session stored on your Railway service. Google session was not uploaded.")
