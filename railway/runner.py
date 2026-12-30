"""NUVORA Railway runner. One browser per batch; no polling when idle."""
import hmac
import json
import os
import re
import threading
import time
from decimal import Decimal
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse
from urllib.request import Request, urlopen

PAGE = "https://www.smile.one/merchant/mobilelegends?source=other"
DATA = Path(os.getenv("RAILWAY_VOLUME_MOUNT_PATH", "/data"))
TOKEN = os.getenv("NV_RAIL_KEY", "")
SMILE_KEY = os.getenv("SMILE_KEY", "")
STORE = os.getenv("STORE_URL", "")
LIVE = os.getenv("LIVE_BUY", "") == "YES"
MAX_COIN = Decimal(os.getenv("MAX_COIN_PER_ORDER", "0"))
MUTEX = threading.Lock()
WAKE = threading.Event()
STATE = {"busy": False, "last": "idle"}
SESSION = DATA / "smile-session.json"
DEC = re.compile(r"\d{1,7}(?:[.,]\d{1,2})?")
OID = re.compile(r"(?:W|D-)[A-F0-9]{16}")
SUPPORTED = {"💎 Normal Diamond", "💎 Double Diamond", "🌟 Special Bundle"}

class Hold(Exception):
    pass

def amount(text):
    text = str(text).strip()
    if not DEC.fullmatch(text):
        raise Hold("Unclear Smile Coin amount")
    value = Decimal(text.replace(",", "."))
    if value <= 0:
        raise Hold("Invalid Smile Coin amount")
    return value

def clean_state(state):
    if not isinstance(state, dict):
        raise Hold("Invalid browser session")
    def smile(host):
        return host.lstrip(".") in ("smile.one", "www.smile.one")
    cookies = [c for c in state.get("cookies", []) if smile(c.get("domain", ""))]
    origins = [o for o in state.get("origins", []) if urlparse(o.get("origin", "")).scheme=="https" and smile(urlparse(o["origin"]).hostname or "")]
    if not cookies:
        raise Hold("No Smile.One session cookies")
    return {"cookies": cookies, "origins": origins}

def gas(op, **payload):
    if not re.fullmatch(r"https://script.google.com/macros/s/[\w-]+/exec", STORE):
        raise Hold("Invalid STORE_URL")
    if not re.fullmatch(r"[a-f0-9]{64}", SMILE_KEY):
        raise Hold("Missing SMILE_KEY")
    req = Request(STORE, data=json.dumps(dict(action="nv_smile", access=SMILE_KEY, op=op, **payload)).encode(), headers={"Content-Type": "application/json"})
    with urlopen(req, timeout=35) as response:
        result = json.load(response)
    if result.get("ok") is not True:
        raise Hold("Sheet refused " + op)
    return result

def package_match(category, name, label):
    label = re.sub(r"\s+", "", label).lower()
    m = re.fullmatch(r"(?:diamond|diamonds|diamante|diamantes)[×x]?(\d+)\+(\d+)", label)
    if category=="💎 Double Diamond":
        d = re.fullmatch(r"(50|150|250|500)\+\1", name)
        return bool(d and m and m[1]==m[2]==d[1])
    if category=="💎 Normal Diamond":
        n = re.fullmatch(r"([\d,]+)(?:\s*Diamonds?)?", name, re.I)
        # Double-bonus packages cannot be substituted for an ordinary package.
        return bool(n and m and m[1]!=m[2] and int(m[1])+int(m[2])==int(n[1].replace(",","")))
    if category=="🌟 Special Bundle" and name=="Weekly Pass":
        return label in ("passesemanaldediamante","passesemanaldiamante","weeklydiamondpass","weeklypass")
    return False

def unique(locator):
    visible = [x for x in locator.all() if x.is_visible()]
    if len(visible)!=1:
        raise Hold("Missing or ambiguous Smile.One control")
    return visible[0]

def selected(loc):
    # A selected payment has an active/selected class, an ARIA state or
    # a visible selected indicator. Buy button amount is independently checked.
    return loc.evaluate("""e=>e.getAttribute('aria-selected')==='true'||e.getAttribute('aria-checked')==='true'||e.getAttribute('aria-pressed')==='true'||/(?:^|[\\s_-])(active|selected|checked|current)(?:$|[\\s_-])/i.test(e.className)||!![...e.querySelectorAll('.checked,.selected,.active,.cartao-check')].find(x=>x.getClientRects().length)""")

def verify_url(page):
    u=urlparse(page.url)
    if u.scheme!="https" or u.hostname not in ("www.smile.one","smile.one"):
        raise Hold("Unexpected browser destination")

def prepare(page, job):
    game,zone=str(job["game"]),str(job["zone"])
    if not re.fullmatch(r"[1-9]\d{0,14}",game) or not re.fullmatch(r"[1-9]\d{0,7}",zone):
        raise Hold("Invalid IDs")
    if job["category"] not in SUPPORTED:
        raise Hold("Unsupported game package")
    page.goto(PAGE,wait_until="domcontentloaded",timeout=45000)
    verify_url(page)
    page.locator("#user_id").wait_for(state="visible",timeout=18000)
    # Optional site notification prompt only. No acceptance of terms or security checks.
    cancel=page.get_by_text("Cancelar",exact=True)
    if cancel.count()==1 and cancel.is_visible():
        try: cancel.click(timeout=1500)
        except Exception: pass
    for login in page.locator("a[href*='/customer/account/login']").all():
        if login.is_visible() and re.fullmatch(r"(Entrar|Log in|Login|Sign in)", login.inner_text().strip(),re.I):
            raise Hold("Smile login expired")
    user,server=unique(page.locator("#user_id")),unique(page.locator("#zone_id"))
    user.fill(game); server.fill(zone); server.press("Tab")
    page.wait_for_function("""()=>{const x=document.querySelector('#mnickname');return x&&x.getClientRects().length&&x.innerText.trim().length>0}""",timeout=22000)
    nick=unique(page.locator("#mnickname")).inner_text().strip()
    if not nick or len(nick)>80 or re.search(r"invalid|error|not found|inválido|erro|loading",nick,re.I):
        raise Hold("Player not verified")
    if job.get("nick") and nick!=job["nick"]:
        raise Hold("Player name changed")
    # Match the live package label, including eligibility for double bonus.
    cards=[c for c in page.locator("li:has(h3)").all() if c.is_visible() and package_match(job["category"],job["name"],c.locator("h3").inner_text())]
    if len(cards)!=1: raise Hold("Package or first-purchase eligibility not verified")
    card=cards[0]; card.click(timeout=7000)
    coin=unique(page.locator(".sectionNav-cartao.smilecoin"))
    coin.click(timeout=7000)
    price=coin.locator(".cartao-price.spec-price")
    buy=unique(page.locator(".Nav-btn").filter(has_text=re.compile(r"Comprar agora|Buy now",re.I)))
    pay_price=page.locator("#display-pc-payment-amount")
    def snapshot():
        if user.input_value()!=game or server.input_value()!=zone or page.locator("#mnickname").inner_text().strip()!=nick:
            raise Hold("Player fields changed")
        if not selected(card) or not selected(coin):
            raise Hold("Package or Smile Coin selection not confirmed")
        x=amount(unique(price).inner_text()); y=amount(unique(pay_price).inner_text())
        if x!=y or x!=amount(job["cost"]):raise Hold("Smile Coin price changed")
        if not package_match(job["category"],job["name"],card.locator("h3").inner_text()):raise Hold("Package changed")
        if not buy.evaluate("e=>getComputedStyle(e).pointerEvents!=='none'&&e.getAttribute('aria-disabled')!=='true'"):raise Hold("Buy button disabled")
        return x
    # Wait for the settled, ID-specific price, not a crossed-out price.
    last=None
    for _ in range(12):
        try:
            now=snapshot()
            if now==last: return nick,now,buy,snapshot
            last=now
        except Hold:
            last=None
        page.wait_for_timeout(500)
    raise Hold("Live price or purchase controls not verified")

def validate_receipt(text, job):
    # No success based solely on a toast, a URL, a changed balance or HTTP 200.
    if not re.search(r"(?im)^\s*(?:payment successful|purchase successful|pagamento (?:realizado com sucesso|bem-sucedido)|compra (?:realizada com sucesso|bem-sucedida))\s*[.!]?\s*$",text):
        raise Hold("Purchase result needs review")
    m=re.findall(r"(?im)^\s*(?:Transaction ID|Order ID|Order No\.?|ID da transação|Número do pedido|N[úu]mero da transa[çc][ãa]o)\s*[:#]\s*([A-Za-z0-9-]{6,80})\s*$",text)
    if len(set(m))!=1 or not re.search(r"(?<!\d)"+re.escape(str(job["game"]))+r"(?!\d)",text) or not re.search(r"(?<!\d)"+re.escape(str(job["zone"]))+r"(?!\d)",text):
        raise Hold("Receipt ID or player not verified")
    coin_lines=re.findall(r"(?im)^\s*(?:Smile Coin|Moeda Smile|Amount|Valor)\s*[:=]\s*(\d+(?:[.,]\d{1,2})?)\s*(?:Smile Coins?|Moedas? Smile)?\s*$",text)
    if not coin_lines or not any(amount(v)==amount(job["cost"]) for v in coin_lines):
        raise Hold("Receipt coin cost not verified")
    return m[0]

def alert(reason, order=""):
    print("HOLD",order,reason,flush=True)
    # Optional admin alert; do not log customer details or session data.
    bot=os.getenv("ALERT_BOT_TOKEN",""); chat=os.getenv("ALERT_CHAT_ID","")
    if not re.fullmatch(r"\d+:[\w-]+",bot) or not re.fullmatch(r"\d+",chat):return
    try:
        req=Request("https://api.telegram.org/bot"+bot+"/sendMessage",data=json.dumps({"chat_id":chat,"text":f"NUVORA Smile • {order} • {reason}. Check Orders/Smile history before retry."}).encode(),headers={"Content-Type":"application/json"})
        with urlopen(req,timeout=8):pass
    except Exception:pass

def batch():
    from playwright.sync_api import sync_playwright
    info=gas("status")
    quotes=gas("rail_quotes")["quotes"]
    jobs=gas("list")["jobs"]
    jobs=[j for j in jobs if j["state"]=="rk_smile_wait"] if LIVE and info.get("railMode")=="LIVE" else []
    if not quotes and not jobs:return
    if not SESSION.is_file():
        for q in quotes:gas("rail_quote_result",key=q["key"],nick="",cost=None,canBuy=False)
        alert("Smile session missing");return
    with sync_playwright() as pw:
        browser=pw.chromium.launch(headless=True)
        try:
            ctx=browser.new_context(storage_state=str(SESSION),locale="pt-BR",viewport={"width":1280,"height":900})
            page=ctx.new_page()
            for q in quotes:
                try:
                    nick,cost,_,_=prepare(page,q)
                    gas("rail_quote_result",key=q["key"],nick=nick,cost=float(cost),canBuy=LIVE and MAX_COIN>=cost)
                    STATE["last"]="quote OK"
                except Exception as exc:
                    import traceback
                    frames = traceback.extract_tb(exc.__traceback__)
                    at = next((f for f in reversed(frames) if f.filename == __file__), frames[0])
                    STATE["last"] = "quote held"
                    print("QUOTE_V2", at.name, at.lineno, type(exc).__name__, flush=True)
                    gas("rail_quote_result", key=q["key"], nick="", cost=None, canBuy=False)
            for j in jobs[:8]:
                oid=j["id"]; claimed=False
                if not OID.fullmatch(oid):continue
                try:
                    nick,cost,buy,check=prepare(page,j)
                    if cost>MAX_COIN:raise Hold("Coin limit exceeded")
                    # Durable sheet claim BEFORE the sole purchase click.
                    r=gas("claim",id=oid,name=j["name"],game=str(j["game"]),zone=str(j["zone"]),cost=float(cost),rail=True)
                    if not r.get("claimed"):raise Hold("Claim refused")
                    claimed=True
                    verify_url(page)
                    check()
                    buy.click(timeout=8000)
                    # Verify positive receipt evidence. A timeout is a HOLD, never a retry.
                    receipt=None
                    for _ in range(20):
                        page.wait_for_timeout(1000)
                        verify_url(page)
                        try:receipt=validate_receipt(page.locator("body").inner_text(),j);break
                        except Hold:pass
                    if not receipt:raise Hold("Purchase outcome uncertain")
                    gas("finish",id=oid,sn=receipt,confirm=True)
                    STATE["last"]="delivered"
                except Exception as exc:
                    reason=str(exc) if isinstance(exc,Hold) else "Browser or network error"
                    try:gas("rail_hold",id=oid,reason=reason)
                    except Exception:pass
                    alert(reason,oid)
                    STATE["last"]="review required"
                    # Stop batch after an uncertain click. Never retry a payment.
                    if claimed:break
            # One batch only. Store refreshed Smile session without Google credentials.
            if STATE["last"] in ("quote OK","delivered"):
                refreshed=clean_state(ctx.storage_state());write_state(refreshed)
        finally:browser.close()

def write_state(state):
    DATA.mkdir(mode=0o700,parents=True,exist_ok=True)
    temp=DATA/"session.tmp"
    with temp.open("w") as f:json.dump(state,f)
    os.chmod(temp,0o600);os.replace(temp,SESSION)

def worker():
    while True:
        WAKE.wait();WAKE.clear()
        with MUTEX:
            STATE["busy"]=True
            try:batch()
            except Exception:
                STATE["last"]="runner error";alert("Runner unavailable")
            finally:STATE["busy"]=False

class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args):pass
    def reply(self,status,data):
        body=json.dumps(data).encode()
        self.send_response(status);self.send_header("Content-Type","application/json");self.send_header("Cache-Control","no-store");self.send_header("Content-Length",str(len(body)));self.end_headers();self.wfile.write(body)
    def auth(self):
        return len(TOKEN)==64 and hmac.compare_digest(self.headers.get("Authorization",""),"Bearer "+TOKEN)
    def do_GET(self):
        if self.path=="/health":return self.reply(200,{"ok":True})
        if not self.auth():return self.reply(401,{"ok":False})
        if self.path=="/status":return self.reply(200,{"ok":True,"session":SESSION.is_file(),"live":LIVE,"busy":STATE["busy"],"last":STATE["last"]})
        return self.reply(404,{"ok":False})
    def do_POST(self):
        if not self.auth():return self.reply(401,{"ok":False})
        if self.path=="/wake":
            WAKE.set();return self.reply(202,{"ok":True})
        if self.path=="/session":
            try:
                n=int(self.headers.get("Content-Length","0"))
                if not 0<n<=2_000_000:return self.reply(400,{"ok":False})
                state=clean_state(json.loads(self.rfile.read(n)))
                if not MUTEX.acquire(blocking=False):return self.reply(409,{"ok":False,"error":"Busy"})
                try:write_state(state)
                finally:MUTEX.release()
                return self.reply(200,{"ok":True})
            except Exception:return self.reply(400,{"ok":False,"error":"Invalid state"})
        return self.reply(404,{"ok":False})

if __name__ == "__main__":
    os.umask(0o077)
    if not re.fullmatch(r"[a-f0-9]{64}", TOKEN):
        raise SystemExit("Set NV_RAIL_KEY (64 hex)")
    if LIVE and MAX_COIN <= 0:
        raise SystemExit("Set MAX_COIN_PER_ORDER")

    raw_cookies = os.getenv("SMILE_COOKIES", "").strip()
    if raw_cookies and not SESSION.is_file():
        try:
            c_list = json.loads(raw_cookies)
            state = clean_state({"cookies": c_list, "origins": []})
            write_state(state)
            print("Loaded SMILE_COOKIES into session file", flush=True)
        except Exception as e:
            print("Cookie load error:", e, flush=True)

    threading.Thread(target=worker, daemon=True).start()
    ThreadingHTTPServer(("0.0.0.0", int(os.getenv("PORT", "8080"))), Handler).serve_forever()
