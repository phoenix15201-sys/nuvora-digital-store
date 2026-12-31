"""NUVORA Railway runner. One browser per batch; optional keep-alive for Smile.One session."""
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
TOKEN = os.getenv("NV_RAIL_KEY", "").strip()
SMILE_KEY = os.getenv("SMILE_KEY", "").strip()
STORE = os.getenv("STORE_URL", "").strip()
LIVE = os.getenv("LIVE_BUY", "").strip().upper() == "YES"
# Version-scoped limit so legacy deployments keep their previous cap.
MAX_COIN = Decimal(os.getenv("NV_RECEIPT_MAX_COIN_PER_ORDER", os.getenv("MAX_COIN_PER_ORDER","0")).strip() or "0")
if not MAX_COIN.is_finite() or MAX_COIN > Decimal("1000"):
    raise SystemExit("Invalid receipt limit (maximum 1000)")
KEEP_ALIVE_SECONDS = int(os.getenv("KEEP_ALIVE_SECONDS", "480").strip() or "480")

MUTEX = threading.Lock()
WAKE = threading.Event()
STATE = {"busy": False, "last": "idle", "paused_expired": False}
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
    origins = [
        o for o in state.get("origins", [])
        if urlparse(o.get("origin", "")).scheme == "https"
        and smile(urlparse(o["origin"]).hostname or "")
    ]
    if not cookies:
        raise Hold("No Smile.One session cookies")
    return {"cookies": cookies, "origins": origins}


def gas(op, **payload):
    if not re.fullmatch(r"https://script.google.com/macros/s/[\w-]+/exec", STORE):
        raise Hold("Invalid STORE_URL")
    if not re.fullmatch(r"[a-f0-9]{64}", SMILE_KEY):
        raise Hold("Missing SMILE_KEY")
    req = Request(
        STORE,
        data=json.dumps(dict(action="nv_smile", access=SMILE_KEY, op=op, **payload)).encode(),
        headers={"Content-Type": "application/json"},
    )
    with urlopen(req, timeout=35) as response:
        result = json.load(response)
    if result.get("ok") is not True:
        raise Hold("Sheet refused " + op)
    return result


def original_package_match(category, name, label, smile_label=""):
    raw_label = re.sub(r"\s+", "", label).lower()
    if smile_label:
        target = re.sub(r"\s+", "", smile_label).lower()
        return raw_label == target

    m = re.fullmatch(r"(?:diamond|diamonds|diamante|diamantes)[×x]?(\d+)\+(\d+)", raw_label)
    if category == "💎 Double Diamond":
        d = re.fullmatch(r"(50|150|250|500)\+\1", name)
        return bool(d and m and m[1] == m[2] == d[1])
    if category == "💎 Normal Diamond":
        n = re.fullmatch(r"([\d,]+)(?:\s*Diamonds?)?", name, re.I)
        # Double-bonus packages cannot be substituted for an ordinary package.
        return bool(n and m and m[1] != m[2] and int(m[1]) + int(m[2]) == int(n[1].replace(",", "")))
    if category == "🌟 Special Bundle" and name == "Weekly Pass":
        return raw_label in ("passesemanaldediamante", "passesemanaldiamante", "weeklydiamondpass", "weeklypass")
    return False


def unique(locator):
    visible = [x for x in locator.all() if x.is_visible()]
    if len(visible) != 1:
        raise Hold("Missing or ambiguous Smile.One control")
    return visible[0]


def selected(loc):
    return loc.evaluate(
        """e=>e.getAttribute('aria-selected')==='true'||e.getAttribute('aria-checked')==='true'||e.getAttribute('aria-pressed')==='true'||/(?:^|[\\s_-])(active|selected|checked|current)(?:$|[\\s_-])/i.test(e.className)||!![...e.querySelectorAll('.checked,.selected,.active,.cartao-check')].find(x=>x.getClientRects().length)"""
    )


def verify_url(page):
    u = urlparse(page.url)
    if u.scheme != "https" or u.hostname not in ("www.smile.one", "smile.one"):
        raise Hold("Unexpected browser destination")


def is_login_expired(page):
    for login in page.locator("a[href*='/customer/account/login']").all():
        if login.is_visible() and re.fullmatch(r"(Entrar|Log in|Login|Sign in)", login.inner_text().strip(), re.I):
            return True
    return False


# Package extension. Never accept a URL supplied by a job.
MCGG_PAGE = "https://www.smile.one/merchant/game/magicchessgogo"
MCGG_CATEGORY = re.compile(r"(?:♟️?|🎮|💎)? *(?:MCGG|Magic Chess:? *Go *Go)(?: +Diamonds?)?", re.I)
ML_PACKS = "78+8 156+16 234+23 625+81 1860+335 3099+589 4649+883 7740+1548".split()
MC_PACKS = ML_PACKS + "310+34 465+51 1160+186 1547+278".split()
FIRST = {"50":"50+5", "150":"150+15", "250":"250+25", "500":"500+65"}
WEEK = {"weeklydiamondpass", "weeklypass", "passesemanaldediamante", "passesemanaldiamante"}
SPECIAL = {
    "lukasbattlebounty": {"lukasbattlebounty", "recompensadebatalhadolukas"},
    "battlefordiscounts": {"battlefordiscounts", "batalhepordescontos"},
}


def game_page(category):
    if MCGG_CATEGORY.fullmatch(category.strip()):
        return MCGG_PAGE
    if category in SUPPORTED:
        return PAGE
    raise Hold("Unsupported game package")


def check_game_page(page, target):
    verify_url(page)
    if urlparse(page.url).path.rstrip("/") != urlparse(target).path:
        raise Hold("Unexpected Smile.One game page")


def compact_label(value):
    return re.sub(r"\s+", "", str(value)).casefold()


def diamond_pair(value):
    m = re.fullmatch(r"(?:(?:diamonds?|diamantes?)[×x]?)?([1-9][0-9]*\+[1-9][0-9]*)", compact_label(value))
    return m[1] if m else None


def expected_package(job):
    cat = job["category"]
    mc = game_page(cat) == MCGG_PAGE
    name = str(job["name"]).strip()
    label = str(job.get("smile_label") or "").strip()
    key = compact_label(name)
    if mc:
        key = re.sub("^mcgg", "", key)
    if (mc or cat == "🌟 Special Bundle") and key in WEEK:
        aliases = WEEK
    elif mc and key in SPECIAL:
        aliases = SPECIAL[key]
    else:
        aliases = None
    if aliases:
        if label and compact_label(label) not in aliases:
            raise Hold("Sheet special package mismatch")
        return aliases, False
    if cat == "🌟 Special Bundle":
        raise Hold("Unmapped bundle")
    double = re.fullmatch(r"doublediamond(50|150|250|500)", key) if mc else None
    if cat == "💎 Double Diamond":
        double = re.fullmatch(r"(50|150|250|500)\+\1", key)
        if not double:
            raise Hold("Unknown first purchase package")
    if double:
        pair = FIRST[double[1]]
    else:
        allowed = MC_PACKS if mc else ML_PACKS
        pair = diamond_pair(key)
        if not pair:
            total = re.fullmatch(r"([1-9][0-9]*|[1-9][0-9]{0,2}(?:,[0-9]{3})+)(?:diamonds?)?", key)
            if total:
                choices = [v for v in allowed if sum(map(int,v.split("+"))) == int(total[1].replace(",",""))]
                if len(choices) == 1:
                    pair = choices[0]
        if pair not in allowed:
            raise Hold("Unmapped diamond package")
    if label and diamond_pair(label) != pair:
        raise Hold("Sheet smile_label conflicts with product")
    return {pair}, bool(double)


def package_match(category, name, label, smile_label=""):
    try:
        expected, _ = expected_package(dict(category=category, name=name, smile_label=smile_label))
    except Hold:
        return False
    return (diamond_pair(label) or compact_label(label)) in expected


def card_matches(card, expected):
    headings = card.locator("h3")
    if headings.count() != 1:
        return False
    title = headings.inner_text()
    return (diamond_pair(title) or compact_label(title)) in expected


def choose_package(page, job, target):
    check_game_page(page, target)
    expected, first = expected_package(job)
    cards = [c for c in page.locator("li:has(h3)").all()
             if c.is_visible() and card_matches(c, expected)]
    if len(cards) != 1:
        raise Hold("Package missing or ambiguous")
    card = cards[0]
    if not card.is_enabled() or card.get_attribute("aria-disabled") == "true":
        raise Hold("Package unavailable")
    card.click(timeout=7000)
    return card, expected, first


def wait_quote_login(page, target):
    # The sign-in link can flash during initial page rendering.
    clear = 0
    for _ in range(33):
        check_game_page(page, target)
        clear = 0 if is_login_expired(page) else clear + 1
        if clear >= 5:
            return
        page.wait_for_timeout(250)
    raise Hold("Smile login expired")


class InsufficientCoin(Hold):
    pass


def check_coin_error(page):
    text = page.locator("body").inner_text(timeout=4000)
    if re.search(r"(?im)^\s*(?:saldo (?:de (?:smile coins?|moedas? smile) )?insuficiente|(?:smile coins?|moedas? smile) insuficientes?|insufficient (?:smile coins?|balance|funds|coin balance|smile coin balance)|not enough smile coins?|(?:seu )?saldo (?:é )?insuficiente para (?:realizar|concluir) (?:a |esta )?compra)[.! ]*\s*$", text):
        if re.search(r"(?i)successful|com sucesso|order id|transaction id|número do pedido",text):
            raise Hold("Conflicting purchase signals")
        raise InsufficientCoin("Item not available")


def prepare(page, job, *, quote_only=False):
    game, zone = str(job["game"]), str(job["zone"])
    if not re.fullmatch(r"[1-9]\d{0,14}", game) or not re.fullmatch(r"[1-9]\d{0,7}", zone):
        raise Hold("Invalid IDs")
    target = game_page(job["category"])
    page.goto(target, wait_until="domcontentloaded", timeout=45000)
    check_game_page(page, target)
    user_selector = '#user_id, input[placeholder="User ID" i]'
    server_selector = '#zone_id, input[placeholder="Zone ID" i], input[placeholder="Server ID" i]'
    page.locator(user_selector).first.wait_for(state="visible", timeout=18000)

    cancel = page.get_by_text("Cancelar", exact=True)
    if cancel.count() == 1 and cancel.is_visible():
        try:
            cancel.click(timeout=1500)
        except Exception:
            pass

    if not quote_only:
        if job.get("afterReceipt") is not True:
            raise Hold("Wallet confirmation missing")
        wait_quote_login(page, target)

    user, server = unique(page.locator(user_selector)), unique(page.locator(server_selector))
    user.fill(game)
    server.fill(zone)
    server.press("Tab")
    page.wait_for_function(
        """()=>{const x=document.querySelector('#mnickname');return x&&x.getClientRects().length&&x.innerText.trim().length>0}""",
        timeout=22000,
    )
    nick = unique(page.locator("#mnickname")).inner_text().strip()
    if not nick or len(nick) > 80 or re.search(r"invalid|error|not found|inválido|erro|loading", nick, re.I):
        raise Hold("Player not verified")
    if job.get("nick") and nick != job["nick"]:
        raise Hold("Player name changed")

    if quote_only:
        print("QUOTE_PLAYER_VERIFIED", flush=True)
        wait_quote_login(page, target)
    card, expected, first = choose_package(page, job, target)
    check_game_page(page, target)
    coin = unique(page.locator(".sectionNav-cartao.smilecoin"))
    # Require the selected payment tile to change, stay unique, and match both prices.
    before_bur = coin.evaluate("e => e.classList.contains('bur')")
    coin.click(timeout=7000)
    check_coin_error(page)
    price = coin.locator(".cartao-price.spec-price")
    buy = unique(page.locator(".Nav-btn").filter(has_text=re.compile(r"Comprar agora|Buy now", re.I)))
    pay_price = page.locator("#display-pc-payment-amount")

    check_coin_error(page)

    def snapshot():
        check_coin_error(page)
        if is_login_expired(page):
            raise Hold("Login required")
        check_game_page(page, target)
        if user.input_value() != game or server.input_value() != zone or page.locator("#mnickname").inner_text().strip() != nick:
            raise Hold("Player fields changed")
        if not selected(card):
            raise Hold("Package selection not confirmed")
        if not coin.evaluate("""e => e.matches('.sectionNav-cartao.smilecoin') &&
              !e.matches('[aria-disabled=true],[aria-checked=false],[aria-selected=false],[aria-pressed=false]') &&
              ![...document.querySelectorAll('.sectionNav-cartao')].some(x =>
                 x !== e && (x.matches('.bur,.selected,.active,.checked,.current,[aria-checked=true],[aria-selected=true],[aria-pressed=true]') ||
                      x.querySelector('input:checked')))"""):
            raise Hold("Ambiguous payment method")
        if not selected(coin):
            if before_bur or not coin.evaluate("""e => {
                const marked = [...document.querySelectorAll('.sectionNav-cartao.bur')];
                return e.matches('.sectionNav-cartao.smilecoin.bur') &&
                  marked.length === 1 && marked[0] === e &&
                  !e.matches('[aria-disabled=true],[aria-checked=false],[aria-selected=false],[aria-pressed=false]') &&
                  ![...document.querySelectorAll('.sectionNav-cartao')].some(x =>
                    x !== e && (x.matches('.selected,.active,.checked,.current,[aria-checked=true],[aria-selected=true],[aria-pressed=true]') ||
                    x.querySelector('input:checked')));
            }"""):
                raise Hold("Smile Coin selection not confirmed")
            if not coin.is_visible() or not coin.is_enabled():
                raise Hold("Payment method unavailable")
        x = amount(unique(price).inner_text())
        y = amount(unique(pay_price).inner_text())
        if x != y or x != amount(job["cost"]):
            raise Hold("Smile Coin price changed")
        if not card_matches(card, expected):
            raise Hold("Package changed")
        if not buy.evaluate("e=>getComputedStyle(e).pointerEvents!=='none'&&e.getAttribute('aria-disabled')!=='true'"):
            raise Hold("Buy button disabled")
        return x

    last = None
    last_err = ""
    for _ in range(12):
        try:
            now = snapshot()
            if now == last:
                if quote_only and is_login_expired(page):
                    raise Hold("Smile login expired")
                if quote_only:
                    print("QUOTE_COIN_PRICE_VERIFIED", flush=True)
                return nick, now, buy, snapshot
            last = now
        except InsufficientCoin:
            raise
        except Hold as e:
            last = None
            last_err = str(e)
        page.wait_for_timeout(500)
    raise Hold(f"Live price or purchase controls not verified ({last_err})")

def validate_receipt(text, job):
    if not re.search(
        r"(?im)^\s*(?:payment successful|purchase successful|pagamento (?:realizado com sucesso|bem-sucedido)|compra (?:realizada com sucesso|bem-sucedida))\s*[.!]?\s*$",
        text,
    ):
        raise Hold("Purchase result needs review")
    m = re.findall(
        r"(?im)^\s*(?:Transaction ID|Order ID|Order No\.?|ID da transação|Número do pedido|N[úu]mero da transa[çc][ãa]o)\s*[:#]\s*([A-Za-z0-9-]{6,80})\s*$",
        text,
    )
    if (
        len(set(m)) != 1
        or not re.search(r"(?<!\d)" + re.escape(str(job["game"])) + r"(?!\d)", text)
        or not re.search(r"(?<!\d)" + re.escape(str(job["zone"])) + r"(?!\d)", text)
    ):
        raise Hold("Receipt ID or player not verified")
    coin_lines = re.findall(
        r"(?im)^\s*(?:Smile Coin|Moeda Smile|Amount|Valor)\s*[:=]\s*(\d+(?:[.,]\d{1,2})?)\s*(?:Smile Coins?|Moedas? Smile)?\s*$",
        text,
    )
    if not coin_lines or not all(amount(v) == amount(job["cost"]) for v in coin_lines):
        raise Hold("Receipt coin cost not verified")
    return m[0]


def alert(reason, order=""):
    print("HOLD", order, reason, flush=True)
    bot = os.getenv("ALERT_BOT_TOKEN", "").strip()
    chat = os.getenv("ALERT_CHAT_ID", "").strip()
    if not re.fullmatch(r"\d+:[\w-]+", bot) or not re.fullmatch(r"\d+", chat):
        return
    try:
        req = Request(
            "https://api.telegram.org/bot" + bot + "/sendMessage",
            data=json.dumps({
                "chat_id": chat,
                "text": f"NUVORA Smile • {order} • {reason}. Check Orders/Smile history before retry.",
            }).encode(),
            headers={"Content-Type": "application/json"},
        )
        with urlopen(req, timeout=8):
            pass
    except Exception:
        pass


def write_state(state):
    DATA.mkdir(mode=0o700, parents=True, exist_ok=True)
    temp = DATA / "session.tmp"
    with temp.open("w") as f:
        json.dump(state, f)
    os.chmod(temp, 0o600)
    os.replace(temp, SESSION)


def batch():
    from playwright.sync_api import sync_playwright

    info = gas("status")
    quotes = gas("rail_quotes")["quotes"]
    jobs = gas("list")["jobs"]
    jobs = [j for j in jobs if j["state"] == "rk_smile_wait" and j.get("afterReceipt") is True] if info.get("receiptVersion")==2 and info.get("active") and LIVE and info.get("railMode") == "LIVE" else []
    print(f"BATCH quotes={len(quotes)} jobs={len(jobs)}", flush=True)
    if not quotes and not jobs:
        return
    if not SESSION.is_file():
        for q in quotes:
            gas("rail_quote_result", key=q["key"], nick="", cost=None, canBuy=False)
        for j in jobs:
            gas("rail_hold", id=j["id"], reason="Missing session")
        alert("Smile session missing")
        return

    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True)
        try:
            ctx = browser.new_context(storage_state=str(SESSION), locale="pt-BR", viewport={"width": 1280, "height": 900})
            page = ctx.new_page()
            for q in quotes:
                try:
                    nick, cost, verified_buy, _ = prepare(page, q, quote_only=True)
                    reply = gas("rail_quote_result", key=q["key"], nick=nick, cost=float(cost), afterReceipt=True, receiptVersion=2, canBuy=info.get("receiptVersion")==2 and info.get("active") is True and q.get("liveTarget") is True and verified_buy is not None and LIVE and MAX_COIN >= cost and not expected_package(q)[1])
                    if reply.get("expired"):
                        STATE["last"] = "quote expired"
                        print("QUOTE_EXPIRED", flush=True)
                        continue
                    STATE["last"] = "quote OK"
                    print("QUOTE_RESULT_SENT", flush=True)
                except Exception as exc:
                    reason = str(exc) if isinstance(exc, Hold) else type(exc).__name__
                    STATE["last"] = "quote held"
                    print("QUOTE_HELD:", reason, flush=True)
                    if reason in ("Smile login expired", "Login required"):
                        STATE["paused_expired"] = True
                        alert("Sign in to Smile.One again before checkout")
                    gas("rail_quote_result", key=q["key"], nick="", cost=None, canBuy=False, lowCoin=isinstance(exc, InsufficientCoin))

            for j in jobs[:8]:
                oid = j["id"]
                claimed = False
                attempt = os.urandom(16).hex()
                if not OID.fullmatch(oid):
                    continue
                try:
                    nick, cost, buy, check = prepare(page, j)
                    if expected_package(j)[1]:
                        raise Hold("Double bonus requires manual eligibility review")
                    if not oid.startswith("W") or not j.get("nick"):
                        raise Hold("Unexpected order")
                    if cost > MAX_COIN:
                        raise Hold("Coin limit exceeded")
                    r = gas("claim", attempt=attempt, id=oid, name=j["name"], game=str(j["game"]), zone=str(j["zone"]), cost=float(cost), rail=True, afterReceipt=True)
                    if not r.get("claimed"):
                        raise Hold("Claim refused")
                    claimed = True
                    verify_url(page)
                    check()
                    if not buy.is_enabled() or not buy.is_visible():
                        raise Hold("Buy disabled")
                    # One real click only after the locked claim, never in quote mode.
                    if re.search(r"(?i)payment successful|purchase successful|com sucesso|bem-sucedid[oa]", page.locator("body").inner_text()):
                        raise Hold("Previous receipt still visible")
                    buy.click(timeout=8000)
                    receipt = None
                    for _ in range(20):
                        page.wait_for_timeout(1000)
                        verify_url(page)
                        check_coin_error(page)
                        try:
                            receipt = validate_receipt(page.locator("body").inner_text(), j)
                            break
                        except Hold:
                            pass
                    if not receipt:
                        raise Hold("Purchase outcome uncertain")
                    # Retry only the same receipt, never the payment click.
                    proof = dict(attempt=attempt, id=oid, sn=receipt, confirm=True, receiptVerified=True,
                                 name=j["name"], game=str(j["game"]), zone=str(j["zone"]), cost=float(cost))
                    try:
                        result = gas("finish", **proof)
                    except (OSError, ValueError):
                        result = gas("finish", **proof)
                    if result.get("status") != "delivered":
                        raise Hold("Delivery needs reconciliation")
                    STATE["last"] = "delivered"
                    print("LIVE_RECEIPT_SETTLED", flush=True)
                    if len(jobs)>8:
                        WAKE.set()
                except Exception as exc:
                    reason = str(exc) if isinstance(exc, Hold) else "Browser or network error"
                    try:
                        gas("rail_hold", attempt=attempt, id=oid, reason=reason, lowCoin=isinstance(exc, InsufficientCoin))
                    except Exception:
                        pass
                    alert(reason, oid)
                    if claimed and len(jobs)>1:
                        WAKE.set()
                    STATE["last"] = "review required"
                    if claimed:
                        break

            if STATE["last"] in ("quote OK", "delivered"):
                write_state(clean_state(ctx.storage_state()))
                STATE["paused_expired"] = False
        finally:
            browser.close()


def keep_alive_once():
    if not SESSION.is_file() or STATE.get("paused_expired"):
        return
    from playwright.sync_api import sync_playwright

    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True)
        try:
            ctx = browser.new_context(storage_state=str(SESSION), locale="pt-BR", viewport={"width": 1280, "height": 900})
            page = ctx.new_page()
            page.goto(PAGE, wait_until="domcontentloaded", timeout=45000)
            check_game_page(page, PAGE)
            page.locator('#user_id, input[placeholder="User ID" i]').first.wait_for(state="visible", timeout=18000)
            try:
                wait_quote_login(page, PAGE)
            except Hold as error:
                if str(error) != "Smile login expired":
                    raise
                STATE["paused_expired"] = True
                alert("Smile login expired during keep-alive (paused until new session)")
            else:
                STATE["paused_expired"] = False
                write_state(clean_state(ctx.storage_state()))
                print("Keep-alive OK: session refreshed", flush=True)
        except Exception as exc:
            print("Keep-alive error:", repr(exc), flush=True)
        finally:
            browser.close()


def keep_alive_loop():
    if KEEP_ALIVE_SECONDS <= 0:
        return
    while True:
        time.sleep(KEEP_ALIVE_SECONDS)
        if not MUTEX.acquire(blocking=False):
            continue
        try:
            keep_alive_once()
        finally:
            MUTEX.release()


def worker():
    while True:
        WAKE.wait()
        WAKE.clear()
        with MUTEX:
            STATE["busy"] = True
            try:
                batch()
            except Exception as exc:
                STATE["last"] = "runner error"
                print("RUNNER_ERROR:", type(exc).__name__, flush=True)
                alert("Runner unavailable")
            finally:
                STATE["busy"] = False


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def reply(self, status, data):
        body = json.dumps(data).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def auth(self):
        return len(TOKEN) == 64 and hmac.compare_digest(self.headers.get("Authorization", ""), "Bearer " + TOKEN)

    def do_GET(self):
        if self.path == "/health":
            return self.reply(200, {"ok": True})
        if not self.auth():
            return self.reply(401, {"ok": False})
        if self.path == "/status":
            return self.reply(200, {"ok": True, "version":"NV_RECEIPT_LIVE_V2", "login_paused":STATE["paused_expired"], "session": SESSION.is_file(), "live": LIVE, "busy": STATE["busy"], "last": STATE["last"]})
        return self.reply(404, {"ok": False})

    def do_POST(self):
        if not self.auth():
            return self.reply(401, {"ok": False})
        if self.path == "/wake":
            WAKE.set()
            return self.reply(202, {"ok": True})
        if self.path == "/session":
            try:
                n = int(self.headers.get("Content-Length", "0"))
                if not 0 < n <= 2_000_000:
                    return self.reply(400, {"ok": False})
                state = clean_state(json.loads(self.rfile.read(n)))
                if not MUTEX.acquire(blocking=False):
                    return self.reply(409, {"ok": False, "error": "Busy"})
                try:
                    write_state(state)
                    STATE["paused_expired"] = False
                finally:
                    MUTEX.release()
                return self.reply(200, {"ok": True})
            except Exception:
                return self.reply(400, {"ok": False, "error": "Invalid state"})
        return self.reply(404, {"ok": False})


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
            print("Cookie load error:", type(e).__name__, flush=True)       

    print(f"NV_RECEIPT_LIVE_V2 CONFIG LIVE={LIVE} MAX_COIN={MAX_COIN} KEEP_ALIVE={KEEP_ALIVE_SECONDS}s SESSION={SESSION.is_file()}", flush=True)
    threading.Thread(target=worker, daemon=True).start()
    threading.Thread(target=keep_alive_loop, daemon=True).start()
    ThreadingHTTPServer(("0.0.0.0", int(os.getenv("PORT", "8080"))), Handler).serve_forever()
