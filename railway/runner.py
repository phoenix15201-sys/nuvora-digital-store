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
SESSION_SLOTS = max(1, min(5, int(os.getenv("SESSION_SLOTS", "5").strip() or "5")))
KEEP_ALIVE_CHECK_ACTIVATION = os.getenv("KEEP_ALIVE_CHECK_ACTIVATION", "NO").strip().upper() == "YES"

MUTEX = threading.Lock()
WAKE = threading.Event()
STATE = {"busy": False, "last": "idle", "paused_expired": False, "slots_ready": []}
SESSION = DATA / "smile-session.json"


def slot_path(slot: int) -> Path:
    """Return session JSON path for slot 1..SESSION_SLOTS, falling back to legacy smile-session.json."""
    specific = DATA / f"smile-session-{slot}.json"
    if specific.is_file():
        return specific
    return SESSION


def slot_write_path(slot: int) -> Path:
    return DATA / f"smile-session-{slot}.json"


def any_session_exists() -> bool:
    return SESSION.is_file() or any((DATA / f"smile-session-{i}.json").is_file() for i in range(1, SESSION_SLOTS + 1))


def available_slots() -> list:
    return [i for i in range(1, SESSION_SLOTS + 1) if slot_path(i).is_file()]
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
        raise Hold("Store session unavailable")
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
    if category == "🌟 Special Bundle":
        if name == "Weekly Pass":
            return raw_label in WEEK
        norm = re.sub(r"\s+", "", name).casefold()
        if norm in ML_SPECIAL:
            return raw_label in ML_SPECIAL[norm]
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
ML_SPECIAL = {
    "weeklyelitebundle": {"weeklyelitebundle", "weeklyelite", "pacotesemanalelite", "pacotesemanalelitelimitado"},
    "weeklyelite": {"weeklyelitebundle", "weeklyelite", "pacotesemanalelite", "pacotesemanalelitelimitado"},
    "pacotesemanalelite": {"weeklyelitebundle", "weeklyelite", "pacotesemanalelite", "pacotesemanalelitelimitado"},
    "monthlyepicbundle": {"monthlyepicbundle", "monthlyepic", "pacotemensalépico", "pacotemensalepico", "pacotemensalépicolimitado", "pacotemensalepicolimitado"},
    "monthlyepic": {"monthlyepicbundle", "monthlyepic", "pacotemensalépico", "pacotemensalepico", "pacotemensalépicolimitado", "pacotemensalepicolimitado"},
    "pacotemensalépico": {"monthlyepicbundle", "monthlyepic", "pacotemensalépico", "pacotemensalepico", "pacotemensalépicolimitado", "pacotemensalepicolimitado"},
    "pacotemensalepico": {"monthlyepicbundle", "monthlyepic", "pacotemensalépico", "pacotemensalepico", "pacotemensalépicolimitado", "pacotemensalepicolimitado"},
    "twilightpass": {"twilightpass", "passagemdocrepúsculo", "passagemdocrepusculo"},
    "passagemdocrepúsculo": {"twilightpass", "passagemdocrepúsculo", "passagemdocrepusculo"},
    "passagemdocrepusculo": {"twilightpass", "passagemdocrepúsculo", "passagemdocrepusculo"},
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
    elif cat == "🌟 Special Bundle" and key in ML_SPECIAL:
        aliases = ML_SPECIAL[key]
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


def current_card(page, expected):
    cards = [c for c in page.locator("li:has(h3)").all()
             if c.is_visible() and card_matches(c, expected)]
    if len(cards) != 1:
        raise Hold("Package missing or ambiguous")
    card = cards[0]
    if not card.is_enabled() or card.get_attribute("aria-disabled") == "true":
        raise Hold("Package unavailable")
    return card


def wp_selected(card):
    # A positive marker must belong to the identified tile. Ignore decoration
    # outside the tile, and reject conflicting options in the same package list.
    return card.evaluate("""e=>{
      const yes='.active,.selected,.checked,.current,[aria-checked=true],[aria-selected=true],[aria-pressed=true],input[type=radio]:checked';
      const marked=x=>x.matches(yes)||[...x.querySelectorAll(yes)].some(y=>
        y.closest('li')===x && (y.matches('input[type=radio]:checked')||y.getClientRects().length));
      if(e.matches('[aria-disabled=true],[aria-selected=false],[aria-checked=false],[aria-pressed=false]'))return false;
      return marked(e)&&![...e.parentElement.children].some(x=>x!==e&&x.matches('li')&&
        x.getClientRects().length&&x.querySelector('h3')&&marked(x));
    }""")


def ensure_wp(page, target, expected, stage):
    # Retry only a product selector, never a purchase. Resolve by title again
    # since the page can reorder package cards during a payment method change.
    for attempt in range(3):
        check_game_page(page,target)
        card=current_card(page,expected)
        if not wp_selected(card):
            if attempt==2:
                break
            control=card if attempt==0 else card.locator('h3')
            if control.evaluate("e=>!!e.closest('a,form button,.Nav-btn,[type=submit]')"):
                raise Hold("Unexpected package control")
            control.click(timeout=4000)
        stable=0
        for _ in range(10):
            page.wait_for_timeout(150)
            check_game_page(page,target)
            card=current_card(page,expected)
            stable=stable+1 if wp_selected(card) else 0
            if stable>=2:
                print("WP_SELECTED",stage,flush=True)
                return card
    print("WP_SELECTION_FAILED",stage,flush=True)
    raise Hold("Weekly Pass selection not confirmed: "+stage)


def choose_package(page, job, target):
    check_game_page(page, target)
    expected, first = expected_package(job)
    if target==PAGE and expected==WEEK:
        return ensure_wp(page,target,expected,"before_coin"),expected,first
    card=current_card(page,expected)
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
    text = re.sub(r"[^\S\r\n]+", " ", text)
    if re.search(r"(?im)^\s*(?:saldo (?:de (?:smile coins?|moedas? smile) )?insuficiente|(?:smile coins?|moedas? smile) insuficientes?|insufficient (?:smile coins?|balance|funds|coin balance|smile coin balance)|not enough smile coins?|(?:seu )?saldo (?:é )?insuficiente para (?:efetuar|realizar|concluir) (?:a |esta )?compra)[.! ]*\s*$", text):
        if re.search(r"(?i)successful|\bsucesso\b|bem-sucedid[oa]|order id|transaction id|número do pedido|id do pedido|[✓✔✅]",text):
            raise Hold("Conflicting purchase signals")
        raise InsufficientCoin("Item not available")


def wp_history(page,previous=None):
    # Pin the exact merchant entry recorded before Buy. Never navigate to an
    # intermediate redirect, checkout POST, or an unrelated customer's page.
    session=None
    try:
        session=page.context.new_cdp_session(page)
        data=session.send("Page.getNavigationHistory")
        pos=data["currentIndex"]
        if pos<0:
            return None
        entries=data["entries"]
        if previous is None:
            entry=entries[pos]
            if entry["url"]==PAGE and page.url==PAGE:
                return (entry["id"],entry["url"])
            return None
        if pos<1 or previous!=(entries[pos-1]["id"],entries[pos-1]["url"]) or previous[1]!=PAGE:
            return False
        session.send("Page.navigateToHistoryEntry",{"entryId":previous[0]})
        page.wait_for_url(PAGE,wait_until="domcontentloaded",timeout=5000)
        check_game_page(page,PAGE)
        print("WP_BACK_OK",flush=True)
        return True
    except Exception:
        return None
    finally:
        if session:
            try: session.detach()
            except Exception: pass


def prepare(page, job, *, quote_only=False, discover=False, previous=None):
    game, zone = str(job["game"]), str(job["zone"])
    if not re.fullmatch(r"[1-9]\d{0,14}", game) or not re.fullmatch(r"[1-9]\d{0,7}", zone):
        raise Hold("Invalid IDs")
    target = game_page(job["category"])
    repeat=bool(previous is not None and not quote_only and target==PAGE and job.get("name")=="Weekly Pass"
                and job.get("category")=="🌟 Special Bundle" and job.get("nick"))
    from playwright.sync_api import TimeoutError as BrowserTimeout
    user_selector = '#user_id, input[placeholder="User ID" i],input[name="user_id"]'
    server_selector = '#zone_id, input[placeholder="Zone ID" i], input[placeholder="Server ID" i],input[name="zone_id"]'
    if not quote_only and job.get("afterReceipt") is not True:
        raise Hold("Wallet confirmation missing")
    for attempt in range(2):
        stage="page"
        try:
            returned=repeat and previous and not attempt and wp_history(page,previous)
            response=None if returned else page.goto(target,wait_until="domcontentloaded",timeout=18000)
            check_game_page(page,target)
            if response and response.status>=400:
                print("ACCOUNT_HTTP",response.status,flush=True)
                if attempt==0 and response.status in (502,503,504):
                    page.wait_for_timeout(600)
                    continue
                raise Hold("Game page unavailable")
            if is_login_expired(page):
                wait_quote_login(page,target)
            stage="id_form"
            page.locator(":is("+user_selector+"):visible").first.wait_for(state="visible",timeout=10000 if not attempt else 20000)
            page.locator(":is("+server_selector+"):visible").first.wait_for(state="visible",timeout=5500)
            cancel=page.get_by_text("Cancelar",exact=True)
            if cancel.count()==1 and cancel.is_visible():
                cancel.click(timeout=1800)
            if not quote_only:
                wait_quote_login(page,target)
            stage="id_input"
            user,server=unique(page.locator(user_selector)),unique(page.locator(server_selector))
            old=(user.input_value(),server.input_value())
            same=old==(game,zone)
            label=page.locator("#mnickname")
            old_nick=label.inner_text(timeout=1500).strip() if label.count()==1 and label.is_visible() else ""
            if repeat and not same:
                raise Hold("Weekly Pass player changed or missing on return")
            reuse=same and bool(old_nick) and (not job.get("nick") or old_nick==job["nick"])
            if reuse:
                print("WP_ID_REUSED",flush=True)
            else:
                # A prior nickname can remain visible while Smile.One loads the new player.
                stale=bool(old_nick and not same and any(old))
                if not same and any(old):
                    user.fill("",timeout=4000)
                    server.fill("",timeout=4000)
                if not same:
                    user.fill(game,timeout=4000)
                    server.fill(zone,timeout=4000)
                else:
                    server.focus(timeout=2000)
                server.press("Tab",timeout=3500)
                stage="nickname"
                page.wait_for_function(
                    """([prior,stale,wanted])=>{
                        const x=document.querySelector('#mnickname');
                        const n=x?.innerText.trim();
                        return !!(x&&x.getClientRects().length&&n&&!/loading/i.test(n)&&
                            (!stale||n!==prior)&&(!wanted||n===wanted));
                    }""",arg=[old_nick,stale,job.get("nick") or ""],
                    timeout=10000 if not attempt else 24000)
                if not same and any(old):
                    print("ACCOUNT_SAVED_ID_REPLACED",flush=True)
            check_game_page(page,target)
            if user.input_value()!=game or server.input_value()!=zone:
                raise Hold("Player fields changed")
            break
        except BrowserTimeout:
            print("ACCOUNT_TIMEOUT",stage,attempt+1,flush=True)
            if attempt:
                raise Hold("Account timeout at "+stage)
            page.wait_for_timeout(500)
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
    weekly=target==PAGE and expected==WEEK
    if not weekly or not (before_bur or selected(coin)):
        coin.click(timeout=7000)
    if weekly:
        check_coin_error(page)
        card=ensure_wp(page,target,expected,"after_coin")
        coin=unique(page.locator(".sectionNav-cartao.smilecoin"))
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
        if weekly:
            if not wp_selected(current_card(page,expected)) or not wp_selected(card):
                raise Hold("Weekly Pass changed after selection")
        elif not selected(card):
            raise Hold("Package selection not confirmed")
        if not coin.evaluate("""e => e.matches('.sectionNav-cartao.smilecoin') &&
              !e.matches('[aria-disabled=true],[aria-checked=false],[aria-selected=false],[aria-pressed=false]') &&
              ![...document.querySelectorAll('.sectionNav-cartao')].some(x =>
                 x !== e && (x.matches('.bur,.selected,.active,.checked,.current,[aria-checked=true],[aria-selected=true],[aria-pressed=true]') ||
                      x.querySelector('input:checked')))"""):
            raise Hold("Ambiguous payment method")
        if not selected(coin):
            if (before_bur and not weekly) or not coin.evaluate("""e => {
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
        if x != y or (not (discover and quote_only) and x != amount(job["cost"])):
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

ORDER_LABEL = r"(?:ID do Pedido|Order ID|Número do pedido|Order No\.?)"
SERIAL = r"([A-Za-z0-9-]{6,80})"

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


def write_state(state, slot=None):
    DATA.mkdir(mode=0o700, parents=True, exist_ok=True)
    target = slot_write_path(slot) if slot is not None else SESSION
    temp = DATA / f"session-{slot or 'main'}.tmp"
    with temp.open("w") as f:
        json.dump(state, f)
    os.chmod(temp, 0o600)
    os.replace(temp, target)
    if slot is not None:
        STATE["slots_ready"] = available_slots()


# Normal ML only. Separate website base+bonus tokens from sums of retail packs.
from itertools import combinations_with_replacement
PACK = {sum(map(int,x.split("+"))):x for x in ML_PACKS}
NORMAL = "💎 Normal Diamond"
LIMIT = 6

def exact_options(job):
    if job["category"] != NORMAL:
        return None
    name=compact_label(job["name"])
    label=compact_label(job.get("smile_label") or "").replace("×","x")
    m=re.fullmatch(r"([1-9][0-9]{0,4}|[1-9][0-9]?,[0-9]{3})(?:diamonds?)?",name)
    if not m:
        expected_package(job)
        return None
    n=int(m[1].replace(",",""))
    if n in PACK and label in ("",str(n),PACK[n],"diamondx"+PACK[n]):
        return [(n,)]
    if label=="auto":
        return [p for size in range(1,LIMIT+1)
                for p in combinations_with_replacement(sorted(PACK,reverse=True),size) if sum(p)==n]
    if not re.fullmatch(r"[1-9][0-9]{0,4}(?:x[1-6])?(?:\+[1-9][0-9]{0,4}(?:x[1-6])?){0,11}",label):
        expected_package(job)
        return None
    parts=[]
    tokens=label.split("+")
    while tokens:
        if len(tokens)>1 and "+".join(tokens[:2]) in ML_PACKS:
            parts.append(sum(map(int,tokens[:2])))
            del tokens[:2]
            continue
        a,_,b=tokens.pop(0).partition("x")
        # 514 is a documented shorthand for 257 twice.
        parts.extend(([257,257] if a=="514" else [int(a)])*int(b or 1))
    if not 1<=len(parts)<=LIMIT or any(x not in PACK for x in parts) or sum(parts)!=n:
        raise Hold("Combo total or package mismatch")
    return [tuple(parts)]

def component(j,n,cost,nick):
    return dict(j,name=f"{n} Diamonds",smile_label=PACK[n],cost=cost,nick=nick)

def quote_plan(page,j):
    choices=exact_options(j)
    if choices is None:
        nick,cost,buy,_=prepare(page,j,quote_only=True)
        return nick,cost,[],buy is not None
    if not choices:
        raise Hold("No exact package combination")
    nick=""
    prices={}
    for n in sorted(set(x for choice in choices for x in choice)):
        nick,c,_,_=prepare(page,component(j,n,None,nick),quote_only=True,discover=True)
        prices[n]=c
    total,_,best=min((sum(prices[n] for n in p),len(p),p) for p in choices)
    if total!=amount(j["cost"]):
        raise Hold("Exact package cost differs from Sheet K")
    plan=[[n,str(prices[n])] for n in best]
    return nick,total,plan,True

def preflight(page,total):
    account=os.getenv("SMILE_TOPUP_EMAIL","").strip().lower()
    if not account:
        raise Hold("Combo balance account not configured")
    pages=list(page.context.pages)
    try:
        value=coin_read(page,account,time.monotonic()+12,refresh=True)
        if value is None:
            raise Hold("Cannot verify combo balance")
        if Decimal(value)<total:
            raise InsufficientCoin("Item not available")
    finally:
        for child in page.context.pages:
            if child not in pages:
                child.close()

def order_parts(j):
    n=j.get("units",1)
    if type(n) is not int or not 1<=n<=10:
        raise Hold("Invalid quantity")
    if n>1:
        plan=j.get("plan") or []
        if not 0<len(plan)<=10 or len(plan)%n:
            raise Hold("Missing repeat plan")
        unit=plan[:len(plan)//n]
        if unit*n!=plan or sum(amount(v[1]) for v in plan)!=amount(j["cost"]):
            raise Hold("Repeated cost or plan changed")
        one=dict(j,units=1,cost=str(sum(amount(v[1]) for v in unit)),plan=unit)
        if j["category"]=="🌟 Special Bundle" and j["name"]=="Weekly Pass":
            if len(unit)!=1 or unit[0][0]!="WP":
                raise Hold("Weekly plan mismatch")
            parts=[dict(one,plan=[])]
        elif j["category"]==NORMAL:
            parts=order_parts(one)
        else:
            raise Hold("Unsupported repeat")
        return [dict(part) for _ in range(n) for part in parts]
    choices=exact_options(j)
    plan=j.get("plan")
    if not plan:
        if choices is not None:
            if len(choices)!=1 or len(choices[0])!=1:
                raise Hold("Missing confirmed combo plan")
            return [component(j,choices[0][0],j["cost"],j["nick"])]
        if expected_package(j)[1]:
            return [j]
        return [j]
    if not choices or tuple(x[0] for x in plan) not in choices or sum(amount(x[1]) for x in plan)!=amount(j["cost"]):
        raise Hold("Confirmed plan changed")
    return [component(j,n,c,j["nick"]) for n,c in plan]

SUCCESS_LINE=re.compile(r"(?im)^\s*[✓✔✅️]*\s*(?:successful|success|sucesso|(?:payment|purchase|order) successful|(?:pagamento|compra) (?:realizad[oa] com sucesso|bem-sucedid[oa]))\s*[.!✓✔✅️]*\s*$")
BAD_RESULT=re.compile(r"(?i)\b(?:unsuccessful|failure|failed|rejected|cancelled|canceled|pending|refused|falhou|recusado|cancelado|pendente|insuficiente|insufficient|estornado|refunded|declined|processing|processando)\b")
def optional_balance(page):
    account=os.getenv("SMILE_TOPUP_EMAIL","").strip().lower()
    if not account or not hasattr(page,"context"):
        return None
    tabs=list(page.context.pages)
    try:
        val=coin_read(page,account,time.monotonic()+10,refresh=True)
        return Decimal(val) if val is not None else None
    except Exception:
        return None
    finally:
        for tab in page.context.pages:
            if tab not in tabs:
                try: tab.close()
                except Exception: pass

def debit_proof(page, before, unit, defer=False):
    # Read only the account balance. Do not refresh or submit the purchase page.
    if before is None or before < unit:
        raise Hold("Missing pre-purchase balance")
    temporary=re.compile(r"(?i)\b(?:processing|processando|pending|pendente|loading|aguarde)\b")
    hard=re.compile(r"(?i)\b(?:error|erro|captcha|denied|expired|falha|inválido|estorno|chargeback|não foi possível|não realizada)\b")
    def state():
        verify_url(page)
        check_coin_error(page)
        text=page.locator("body").inner_text(timeout=3000)
        # The result page can show Login even with a valid account.
        # Only the fresh, account-checked balance tab is authoritative here.
        clean=temporary.sub("",text)
        if BAD_RESULT.search(clean) or hard.search(clean):
            return "blocked"
        if temporary.search(text):
            return "pending"
        if SUCCESS_LINE.search(text) or re.search(r"(?m)^\s*[✓✔✅]\ufe0f?\s*$",text):
            return "success"
        return "message" if urlparse(page.url).path.startswith("/message/") else "waiting"
    deadline=time.monotonic()+35
    for wait in (450,600,950,1500,2200,3200,4200,5500):
        if time.monotonic()>deadline: break
        page.wait_for_timeout(wait)
        signal=state()
        if signal=="blocked":
            print("RESULT_BLOCKED",flush=True)
            raise Hold("Conflicting purchase result")
        if signal=="pending":
            print("RESULT_WAIT",signal,flush=True)
            continue
        if defer and signal=="success" and urlparse(page.url).path.startswith("/message/") and SUCCESS_LINE.search(page.locator("body").inner_text(timeout=2500)):
            return None,"success"
        after=optional_balance(page)
        if after is None or after==before:
            continue
        if after<0 or before-after!=unit:
            raise Hold("Unexpected Smile Coin movement")
        signal=state()
        if signal=="blocked":
            raise Hold("Conflicting final result")
        if signal in ("success","message","waiting"):
            return after,("balance" if signal=="waiting" else signal)
    raise Hold("Coin debit not confirmed")


def execute_order(page,ctx,j,attempt,progress,slot_contexts=None):
    oid=j["id"]
    cost=amount(j["cost"])
    if not oid.startswith("W") or not j.get("nick") or j.get("afterReceipt") is not True or not LIVE or cost>MAX_COIN:
        raise Hold("Wallet authorization or coin limit")
    parts=order_parts(j)
    multi=len(parts)>1
    progress["count"]=len(parts)
    if multi:
        # Repeated WP has one SKU. The first live prepare verifies it before claim.
        if not (j["category"]=="🌟 Special Bundle" and j["name"]=="Weekly Pass"):
            for part in {p["name"]:p for p in parts}.values():
                prepare(page,part,quote_only=True)
    start=j.get("resumeAt",0)
    if type(start) is not int or start not in (0,1,2,3) or (start and
        (oid!="W7709C32BABB84290" or len(parts)!=5 or j["name"]!="Weekly Pass" or
         str(j["game"])!="726802230" or str(j["zone"])!="8903")):
        raise Hold("Invalid resume request")
    progress["done"]=start
    proof=dict(coinVersion=386,resumeAt=start,attempt=attempt,id=oid,name=j["name"],game=str(j["game"]),zone=str(j["zone"]),cost=float(cost))
    proofs=[]
    last_balance=None
    wp_multi=multi and j["category"]=="🌟 Special Bundle" and j["name"]=="Weekly Pass"
    fast=wp_multi and j.get("wpBatch")==389
    if oid=="W7709C32BABB84290" and (start!=3 or not fast or j.get("recoveryVersion")!=392):
        raise Hold("Need Apps Script 392 and confirmed WP offset 3")
    previous=None
    for idx,part in enumerate(parts[start:],start):
        slot = (idx % SESSION_SLOTS) + 1
        active_ctx, active_page = (slot_contexts[slot] if slot_contexts and slot in slot_contexts else (ctx, page))
        print(f"UNIT_SLOT {idx+1}/{len(parts)} -> session-{slot}", flush=True)
        use_prev = (previous or False) if (wp_multi and idx>start and not slot_contexts) else None
        nick,unit,buy,check=prepare(active_page,part,previous=use_prev) if use_prev is not None else prepare(active_page,part)
        if idx==start:
            initial=optional_balance(active_page)
        before=(initial-sum(amount(x["cost"]) for x in parts[start:idx])) if fast and initial is not None else (initial if idx==start else optional_balance(active_page))
        if before is None or not before.is_finite() or unit!=amount(part["cost"]):
            raise Hold("Cannot verify price or balance")
        if last_balance is not None and before!=last_balance:
            raise Hold("Other balance activity")
        if before<sum(amount(x["cost"]) for x in parts[idx:]):
            raise InsufficientCoin("Insufficient balance for remaining units")
        if idx==start:
            if not gas("claim",**proof,rail=True,afterReceipt=True,plan=j.get("plan") or []).get("claimed"):
                raise Hold("Claim refused")
            progress["claimed"]=True
        if multi and not gas("part_start",**proof,index=idx).get("allowed"):
            raise Hold("Part not authorized")
        verify_url(active_page)
        if check()!=unit or not buy.is_enabled() or not buy.is_visible():
            raise Hold("Buy disabled")
        prior=active_page.locator("body").inner_text()
        if SUCCESS_LINE.search(prior) or re.search(r"(?i)payment successful|purchase successful|com sucesso|bem-sucedid[oa]|id do pedido\s*:",prior):
            raise Hold("Previous receipt still visible")
        previous=wp_history(active_page) if (wp_multi and idx+1<len(parts) and not slot_contexts) else None
        if previous and check()!=unit:
            raise Hold("Player or price changed")
        progress["started"]=idx+1
        print(f"UNIT_BUY {idx+1}/{len(parts)} (session-{slot})", flush=True)
        buy.click(timeout=8000)
        if fast:
            after,signal=debit_proof(active_page,initial,sum(amount(x["cost"]) for x in parts[start:idx+1]),idx+1<len(parts))
        else:
            after,signal=debit_proof(active_page,before,unit)
        last_balance=after
        for label,key in [(r"(?:UID/Email|User ID|Game ID)","game"),(r"(?:Server ID|Zone ID|ID do servidor)","zone")]:
            vals=re.findall(r"(?im)^\s*"+label+r"\s*[:#]\s*(\d+)",active_page.locator("body").inner_text(timeout=2000))
            if vals and set(vals)!={str(part[key])}:
                raise Hold("Result player mismatch")
        entry=dict(index=idx,before=str(before),after=str(after),signal=signal)
        if fast:
            entry=dict(index=idx,initial=str(initial),observed=None if after is None else str(after),signal=signal)
        proofs.append(entry)
        if multi and not gas("part_done",**proof,index=idx,coinProof=entry).get("recorded"):
            raise Hold("Debit not recorded")
        # Persist refreshed cookies for this slot immediately after a verified debit
        try:
            write_state(clean_state(active_ctx.storage_state()), slot=slot)
        except Exception:
            pass
        progress["done"]=start+len(proofs)
        print("WP_SUCCESS" if after is None else "COIN_VERIFIED",idx+1,"of",len(parts),signal,f"(session-{slot})",flush=True)
    if fast:
        if last_balance is None or initial-last_balance!=sum(amount(x["cost"]) for x in parts[start:]):
            raise Hold("Final WP total mismatch")
        print("WP_TOTAL_VERIFIED",len(parts)-start,flush=True)
    proof.update(confirm=True,coinProofs=proofs)
    try:
        result=gas("finish",**proof)
    except (OSError,ValueError):
        result=gas("finish",**proof)
    if result.get("status")!="delivered":
        raise Hold("Delivery needs reconciliation")


def batch():
    from playwright.sync_api import sync_playwright

    info = gas("status")
    if info.get("coinVersion")!=386:
        print("NEED_CODE_GS_386",flush=True)
        return
    quotes = gas("rail_quotes")["quotes"]
    jobs = gas("list")["jobs"]
    jobs = [j for j in jobs if j["state"] == "rk_smile_wait" and j.get("afterReceipt") is True] if info.get("receiptVersion")==2 and info.get("active") and LIVE and info.get("railMode") == "LIVE" else []
    print(f"BATCH quotes={len(quotes)} jobs={len(jobs)}", flush=True)
    if not quotes and not jobs:
        return
    if not any_session_exists():
        for q in quotes:
            gas("rail_quote_result", key=q["key"], nick="", cost=None, canBuy=False)
        for j in jobs:
            gas("rail_hold", id=j["id"], reason="Missing session")
        alert("Smile session missing")
        return

    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True)
        try:
            slot_contexts = {}
            for slot in range(1, SESSION_SLOTS + 1):
                sp = slot_path(slot)
                if sp.is_file():
                    s_ctx = browser.new_context(storage_state=str(sp), locale="pt-BR", viewport={"width": 1280, "height": 900})
                    slot_contexts[slot] = (s_ctx, s_ctx.new_page())
            if not slot_contexts:
                raise Hold("No usable Smile.One sessions")
            first_slot = sorted(slot_contexts)[0]
            ctx, page = slot_contexts[first_slot]
            for q in quotes:
                try:
                    nick, cost, plan, supported = quote_plan(page, q)
                    units=q.get("units",1)
                    if type(units) is not int or not 1<=units<=10 or units*max(1,len(plan))>10 or cost*units>MAX_COIN:
                        raise Hold("Quantity exceeds limit")
                    if units>1 or len(plan)>1:
                        preflight(page,cost*units)

                    reply = gas("rail_quote_result", repeatVersion=38, units=units, key=q["key"], nick=nick, cost=float(cost), afterReceipt=True, receiptVersion=2, canBuy=info.get("receiptVersion")==2 and info.get("active") is True and q.get("liveTarget") is True and supported and LIVE and MAX_COIN >= cost, plan=plan)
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
                progress=dict(claimed=False,count=1,done=0,started=0)
                attempt = os.urandom(16).hex()
                if not OID.fullmatch(oid):
                    continue
                try:
                    execute_order(page,ctx,j,attempt,progress,slot_contexts=slot_contexts)
                    STATE["last"] = "delivered"
                    print("LIVE_COIN_SETTLED", flush=True)
                    if len(jobs)>8:
                        WAKE.set()
                except Exception as exc:
                    reason = str(exc) if isinstance(exc, Hold) else "Browser or network error"
                    try:
                        claimed=progress["claimed"]
                        if progress["count"]>1:
                            reason=f'Combo verified {progress["done"]}/{progress["count"]} • {reason}'
                        gas("rail_hold", attempt=attempt, id=oid, reason=reason, lowCoin=isinstance(exc, InsufficientCoin) and not progress["started"])
                    except Exception:
                        pass
                    alert(reason, oid)
                    if claimed and len(jobs)>1:
                        WAKE.set()
                    STATE["last"] = "review required"
                    if isinstance(exc, InsufficientCoin):
                        break

            for slot, (s_ctx, _) in slot_contexts.items():
                try:
                    write_state(clean_state(s_ctx.storage_state()), slot=slot)
                except Exception:
                    pass
            if STATE["last"] in ("quote OK", "delivered"):
                STATE["paused_expired"] = False
        finally:
            browser.close()


def keep_alive_once():
    if not any_session_exists() or STATE.get("paused_expired"):
        return
    from playwright.sync_api import sync_playwright

    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True)
        try:
            any_ok = False
            saw_expired = False
            for slot in range(1, SESSION_SLOTS + 1):
                sp = slot_path(slot)
                if not sp.is_file():
                    continue
                ctx = browser.new_context(storage_state=str(sp), locale="pt-BR", viewport={"width": 1280, "height": 900})
                try:
                    page = ctx.new_page()
                    page.route("**/*", lambda route: route.abort() if route.request.resource_type in ("image", "font", "media") else route.continue_())
                    page.goto(PAGE, wait_until="domcontentloaded", timeout=60000)
                    check_game_page(page, PAGE)
                    page.locator('#user_id, input[placeholder="User ID" i]').first.wait_for(state="visible", timeout=45000)
                    try:
                        wait_quote_login(page, PAGE)
                    except Hold as error:
                        if str(error) != "Smile login expired":
                            raise
                        saw_expired = True
                        print(f"Keep-alive EXPIRED: session-{slot}", flush=True)
                        continue
                    any_ok = True
                    # Always save refreshed cookies when main game page login is valid.
                    write_state(clean_state(ctx.storage_state()), slot=slot)
                    if KEEP_ALIVE_CHECK_ACTIVATION:
                        account = os.getenv("SMILE_TOPUP_EMAIL", "").strip().lower()
                        if account:
                            page.goto(ACTIVATION, wait_until="domcontentloaded", timeout=7200)
                            if not wait_activation(page, account):
                                print(f"ACCOUNT_390 keep_alive_activation_warn session-{slot}", flush=True)
                    print(f"Keep-alive OK: session-{slot} refreshed", flush=True)
                except Exception as slot_exc:
                    print(f"Keep-alive error (session-{slot}):", repr(slot_exc), flush=True)
                finally:
                    ctx.close()
            if any_ok:
                STATE["paused_expired"] = False
            elif saw_expired:
                STATE["paused_expired"] = True
                alert("All Smile.One sessions expired during keep-alive (paused until new session)")
            else:
                print("Keep-alive: transient timeout/error on all slots; keeping bot active", flush=True)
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



# Owner voucher redemption, independent of checkout and wallet accounting.
ACTIVATION = "https://www.smile.one/customer/activationcode"

def activation_status(page,account):
    url=urlparse(page.url)
    if url.scheme!="https" or url.netloc!="www.smile.one":
        return "unexpected_origin"
    if "login" in url.path.lower() or "signin" in url.path.lower():
        return "login_required"
    if url.path.rstrip("/")!="/customer/activationcode":
        return "unexpected_path"
    text=page.locator("body").inner_text(timeout=1500)
    # Inline controls can join the email with button text in innerText.
    labels=page.locator("body").evaluate("""el=>{
      const w=document.createTreeWalker(el,NodeFilter.SHOW_TEXT), out=[];
      while(w.nextNode()){const n=w.currentNode;
        if(n.nodeValue.includes('@') && n.parentElement.getClientRects().length) out.push(n.nodeValue);
      }return out.join(' ');
    }""")
    mails=set(re.findall(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}",labels.lower()))
    for value in page.locator("input:visible").evaluate_all("xs=>xs.map(x=>x.value)"):
        if "@" in value:
            mails.add(value.strip().lower())
    if not mails:
        return "identity_missing"
    if mails!={account}:
        return "multiple_identities" if len(mails)>1 else "email_mismatch"
    if not re.search(r"\b(?:brasil|brazil)\b", text,re.I):
        return "region_missing"
    return "verified"

def wait_activation(page,account):
    for n in range(13):
        status=activation_status(page,account)
        if status=="verified":
            return True
        if status not in ("identity_missing","region_missing") or n==12:
            break
        page.wait_for_timeout(300)
    print("ACCOUNT_390",status,flush=True)
    return False

def topup_form(page, account, expected=""):
    if activation_status(page,account)!="verified" or (expected and page.url.split("#")[0].rstrip("/")!=ACTIVATION):
        return "account"
    text=page.locator("body").inner_text(timeout=1500)
    if not re.search(r"activation code|código de ativação|redeem code",text,re.I):
        return "form"
    fields = page.locator('input:is(:not([type]),[type=text],[type=tel],[type=number],[type=password]):visible:enabled:not([readonly]),textarea:visible:enabled:not([readonly])')
    choices = [x for x in fields.all() if x.input_value().strip()==expected]
    label = re.compile(r"^\s*(?:redeem to my account|resgatar (?:para|na) (?:a )?minha conta)\s*$",re.I)
    btn = page.get_by_text(label)
    visible = [x for x in btn.all() if x.is_visible()]
    if len(choices)!=1 or len(visible)!=1:
        return "form"
    return choices[0],visible[0]

def read_brazil_balance(text):
    # Restrict matches to a labelled balance block. Never guess from the first number.
    text = " ".join(text.replace("\u200b","").split())
    marker = r"(?:brasil|brazil)(?:\s*\(\s*(?:brasil|brazil)\s*\))?"
    number = r"([0-9]{1,3}(?:\.[0-9]{3}){1,2},[0-9]{1,2}|[0-9]{1,3}(?:,[0-9]{3}){1,2}\.[0-9]{1,2}|[0-9]{1,7}(?:[.,][0-9]{1,2})?)(?![0-9.,%])"
    sep = r"(?:\s|[:：|\-•🪙]|smile\s*coins?|coins?|moedas?){0,16}"
    def normalized(v):
        if "." in v and "," in v:
            v=v.replace("." if v.rfind(",")>v.rfind(".") else ",","")
        return v.replace(",",".")
    values = set()
    for m in re.finditer(r"(?i)\b(?:balance|saldo)(?:\s+(?:disponível|atual|de smile coins?))?"+sep+
                         r"(?:"+marker+sep+r")?"+number,text):
        values.add(normalized(m.group(1)))
    if not values:
        for m in re.finditer(r"(?i)\b"+marker+sep+number,text):
            if re.search(r"(?i)balance|saldo",text[max(0,m.start()-60):m.start()]):
                values.add(normalized(m.group(1)))
    return next(iter(values)) if len(values)==1 else None


def probe_activation(page,field,btn,db):
    # Check only. Do not type, submit, navigate away or reset the attempt database.
    amount=None
    for _ in range(5):
        if page.url.split("#")[0].split("?")[0].rstrip("/")!=ACTIVATION:
            return "account"
        amount=read_brazil_balance(page.locator("body").inner_text(timeout=1200))
        if amount is not None:
            break
        page.wait_for_timeout(350)
    try:
        btn.click(trial=True,timeout=1200)
        access="actionable"
    except Exception:
        access="disabled_or_obscured_while_empty"
    print("TOPUP probe","balance_found" if amount is not None else "balance_unreadable",
          "editable" if field.is_editable() else "not_editable",access,flush=True)
    return {"status":"ready","balance":amount,
            "attempts":db.execute("SELECT COUNT(*) FROM attempts").fetchone()[0]}


REDEEM_CONFIRM=re.compile(r"^\s*(?:confirmar|confirm|confirm redemption|confirmar resgate)\s*$",re.I)

def redeem_confirmation(page, account, code, recovery300=False, evidence=None):
    # A new, visible redemption prompt on the same activation page only.
    if page.url.split("#")[0].rstrip("/") != ACTIVATION:
        return None,"wrong_page"
    candidates=[x for x in page.get_by_text(REDEEM_CONFIRM).all() if x.is_visible()]
    if len(candidates)!=1:
        return None,"nonunique_confirm"
    target=candidates[0].element_handle(timeout=500)
    if target is None:
        return None,"prompt_changed"
    info=target.evaluate("""el=>{
      let dialog=el.closest('dialog,[role=dialog],[role=alertdialog],[aria-modal=true],.modal,.popup,.layui-layer,.swal2-popup,.van-dialog,.el-message-box,.weui-dialog,.mint-msgbox,.ant-modal,.v-dialog');
      for(let p=el.parentElement;!dialog && p && p!==document.body;p=p.parentElement){
        if(/dialog|popup|modal|alert|confirm-box/i.test(p.className||"") ||
           getComputedStyle(p).position==="fixed")dialog=p;
      }
      if(dialog && !/moeda\\s*smile/i.test(dialog.innerText)){
        for(let p=dialog.parentElement;p&&p!==document.body;p=p.parentElement){
          if(/moeda\\s*smile/i.test(p.innerText) && /want to reload/i.test(p.innerText)){dialog=p;break;}
        }
      }
      if(!dialog || dialog===document.body || dialog.querySelector('input:not([type=hidden]),textarea,iframe,select'))return null;
      const link=el.closest('a');
      if(link && !['','#','javascript:;','javascript:void(0)'].includes(link.getAttribute('href')||''))return null;
      if(el.closest('[disabled],[aria-disabled=true]'))return null;
      return [dialog.innerText,el.innerText];
    }""")
    if not info or not REDEEM_CONFIRM.fullmatch(info[1]):
        return None,"unverified_dialog"
    text=" ".join(info[0].split())
    if re.search(r"(?i)captcha|login|sign in|entrar|payment|purchase|checkout|pagar|pagamento|compra|transfer|withdraw|send to|gift|presente|outra conta|other account|another account|senha|password|verification|already used|invalid|inválido|expirad|insufficient|failed|erro|failure|\bBRL\b|R\$",text):
        return None,"unrelated_dialog"
    emails=set(re.findall(r"[\w.%+-]+@[\w.-]+\.[a-zA-Z]{2,}",text.lower()))
    if emails and emails!={account}:
        return None,"account_mismatch"
    # Match the complete text of the Brazil reload dialog, ignoring layout spacing.
    if recovery300 or re.search(r"moeda\s*smile|reload|recharging",text,re.I):
        compact=re.sub(r"\s+","",text).lower().replace("（","(").replace("）",")")
        match=re.fullmatch(
            r"([1-9][0-9]{0,6})moedasmilethecurrencyyouareabouttoexchangeis"
            r"smilecoin-brasil\(brazil\)\.thiscurrencycanonlybeusedinbrasil\(brazil\)\."
            r"afterrecharging,checkyourcurrentbalanceattheusercenter\."
            r"areyousureyouwanttoreload\?confirmarcancel",compact)
        if not match or info[1].strip().lower()!="confirmar":
            return None,"unverified_brazil_prompt"
        if recovery300 and match[1]!="300":
            return None,"amount_mismatch"
        if not target.evaluate("""el=>{
          for(let p=el.parentElement;p&&p!==document.body;p=p.parentElement){
            if(/moeda\\s*smile/i.test(p.innerText)){
              const hits=[...p.querySelectorAll('*')].filter(x=>x.getClientRects().length && x.innerText?.trim().toLowerCase()==='cancel');
              return hits.some(x=>!x.contains(el)&&!el.contains(x));
            }
          }
          return false;
        }"""):
            return None,"cancel_missing"
        if isinstance(topup_form(page,account,code),str):
            return None,"account_or_code_changed"
        if evidence is not None:
            evidence["expected"]=match[1]
        return target,"verified_brazil_reload"
    if not re.search(r"(?i)\b(?:redeem|redemption|resgat\w*|ativar|activation code|código de ativação|recarga|recharge)\b",text):
        return None,"no_redemption_context"
    if not (emails or re.search(r"(?i)my account|your account|this account|minha conta|sua conta|esta conta|confirm redemption|confirmar resgate",text) or code in text):
        return None,"unverified_destination"
    return target,"verified"


def init_recovery(db):
    # Snapshot the single pre-upgrade attempt once. Never enroll new codes.
    with db:
        db.execute("CREATE TABLE IF NOT EXISTS legacy_retry(slot INTEGER PRIMARY KEY CHECK(slot=1),digest TEXT,event INTEGER UNIQUE)")
        db.execute("""INSERT OR IGNORE INTO legacy_retry(slot,digest)
                      SELECT 1,CASE WHEN count(*)=1 THEN min(digest) END FROM attempts""")

        # One pre-upgrade, already consumed V3.6 retry. Never enroll a later retry.
        db.execute("CREATE TABLE IF NOT EXISTS confirm_fix(slot INTEGER PRIMARY KEY CHECK(slot=1),prior INTEGER,event INTEGER UNIQUE)")
        db.execute("""INSERT OR IGNORE INTO confirm_fix(slot,prior)
            SELECT 1,CASE WHEN (SELECT count(*) FROM attempts)=1 THEN event END
            FROM legacy_retry WHERE slot=1""")

        db.execute("CREATE TABLE IF NOT EXISTS br_dialog_recovery(slot INTEGER PRIMARY KEY CHECK(slot=1),prior INTEGER,event INTEGER UNIQUE)")
        db.execute("""INSERT OR IGNORE INTO br_dialog_recovery(slot,prior)
            SELECT 1,CASE WHEN (SELECT count(*) FROM attempts)=1 THEN event END
            FROM confirm_fix WHERE slot=1""")

def run_voucher(page, account, req, db, evidence=None):
    import hashlib
    started=time.monotonic()
    page.set_default_timeout(1800)
    page.goto(ACTIVATION,wait_until="domcontentloaded",timeout=7200)
    if not wait_activation(page,account):
        return "account"
    for attempt in range(6):
        form=topup_form(page,account)
        if form!="form": break
        page.wait_for_timeout(250)
    if isinstance(form,str):
        return form
    field,btn=form
    if req["check"]:
        return probe_activation(page,field,btn,db)
    if page.url.split("#")[0].rstrip("/")!=ACTIVATION: return "account"
    code=req["code"]
    digest=hashlib.sha256(code.upper().encode()).hexdigest()
    init_recovery(db)
    retry=req.get("recover") is True
    fix=False
    recovery300=False
    if db.execute("SELECT 1 FROM br_dialog_recovery WHERE event=?",(req["update"],)).fetchone():
        return "duplicate"
    if db.execute("SELECT 1 FROM confirm_fix WHERE event=?",(req["update"],)).fetchone():
        return "duplicate"
    if retry:
        previous=db.execute("SELECT digest,event FROM legacy_retry WHERE slot=1").fetchone()
        if not previous or previous[0]!=digest or not db.execute("SELECT 1 FROM attempts WHERE digest=?",(digest,)).fetchone():
            return "ineligible"
        if previous[1] is not None:
            fix=db.execute("SELECT 1 FROM confirm_fix WHERE prior=? AND event IS NULL",(previous[1],)).fetchone() is not None
            if not fix:
                recovery300=db.execute("""SELECT 1 FROM br_dialog_recovery a JOIN confirm_fix b ON a.prior=b.event
                    WHERE a.event IS NULL AND b.prior=?""",(previous[1],)).fetchone() is not None
            if not (fix or recovery300) or previous[1]==req["update"]:
                return "duplicate"
        if db.execute("SELECT 1 FROM attempts WHERE event=?",(req["update"],)).fetchone():
            return "duplicate"
        balance=coin_read(page,account,started+11)
        if balance is None or Decimal(balance)!=Decimal("36.6"):
            return "balance_guard"
        if isinstance(topup_form(page,account),str):
            return "account"
    elif db.execute("SELECT 1 FROM attempts WHERE digest=? OR event=?",(digest,req["update"])).fetchone() or db.execute("SELECT 1 FROM legacy_retry WHERE event=?",(req["update"],)).fetchone():
        return "duplicate"
    if evidence is not None:
        evidence["before"]=balance if retry else coin_read(page,account,started+10)
    field.fill(code)
    page.wait_for_timeout(300)
    if field.input_value()!=code or page.url.rstrip("/")!=ACTIVATION:
        return "form"
    again=topup_form(page,account,code)
    if isinstance(again,str):
        return again
    btn.click(trial=True)
    if abs(time.time()-req["issued"])>90:
        return "expired"
    with db:
        if recovery300:
            if not db.execute("UPDATE br_dialog_recovery SET event=? WHERE slot=1 AND event IS NULL AND prior IS NOT NULL",(req["update"],)).rowcount:
                return "duplicate"
        elif fix:
            if not db.execute("UPDATE confirm_fix SET event=? WHERE slot=1 AND prior=? AND event IS NULL",(req["update"],previous[1])).rowcount:
                return "duplicate"
        elif retry:
            if not db.execute("UPDATE legacy_retry SET event=? WHERE slot=1 AND digest=? AND event IS NULL",(req["update"],digest)).rowcount:
                return "duplicate"
        elif not db.execute("INSERT OR IGNORE INTO attempts VALUES(?,?)",(digest,req["update"])).rowcount:
            return "duplicate"
    try:
        old=page.locator("body").inner_text()
        def note_status(response):
            if response.request.resource_type in ("xhr","fetch","document") and urlparse(response.url).hostname in ("smile.one","www.smile.one"):
                print("TOPUP after_click_http",response.request.method,response.status,flush=True)
        page.on("response",note_status)
        if any(x.is_visible() for x in page.get_by_text(REDEEM_CONFIRM).all()):
            print("TOPUP preexisting_prompt",flush=True)
            return "uncertain"
        confirmed=False
        print("TOPUP submit_start",flush=True)
        btn.click(timeout=2500,no_wait_after=True)
        print("TOPUP click_returned",flush=True)
        deadline=min(time.monotonic()+8,started+17)
        reason="no_result"
        while time.monotonic()<deadline:
            page.wait_for_timeout(350)
            loc=urlparse(page.url)
            if loc.netloc!="www.smile.one" or loc.scheme!="https":
                reason="different_origin"
                break
            try:
                msg=page.locator("body").inner_text(timeout=800)
            except Exception:
                reason="navigation"
                continue
            delta="\n".join(x.strip() for x in msg.splitlines() if x.strip() and x.strip() not in old)
            if re.search(r"invalid code|code (?:has been |is )?(?:already used|expired|invalid)|código (?:de ativação )?(?:inválido|expirado|já utilizado|já usado)",delta,re.I):
                return "invalid"
            if re.search(r"captcha|verification required|verificação de segurança",delta,re.I):
                reason="verification"
                break
            if re.search(r"(?im)^(?:redeemed successfully|code redeemed successfully|redemption successful|recharge successful|resgate realizado com sucesso|código resgatado com sucesso|recarga efetuada com sucesso|resgate efetuado com sucesso|código de ativação resgatado com sucesso|activation code redeemed successfully)[!. ]*$",delta):
                return "success"
            if any(x.is_visible() for x in page.get_by_text(REDEEM_CONFIRM).all()):
                if confirmed:
                    reason="confirm_still_visible"
                    continue
                target,reason=redeem_confirmation(page,account,code,recovery300,evidence)
                if target is None:
                    continue
                confirmed=True
                print("TOPUP confirm_start",flush=True)
                target.click(timeout=1800,no_wait_after=True)
                if evidence is not None:
                    evidence["clicked"]=True
                print("TOPUP confirm_returned",flush=True)
                reason="after_confirm"
                deadline=min(time.monotonic()+3,started+12)
                continue
            elif re.search(r"(?i)login|sign in|entrar",delta):
                reason="login_prompt"
            elif delta:
                reason="unrecognized_result"
            elif loc.path!="/customer/activationcode":
                reason="changed_page"
        if evidence is not None and reason in ("unrecognized_result","after_confirm","changed_page"):
            evidence["review"]=True
        print("TOPUP review",reason,flush=True)
    except Exception as exc:
        print("TOPUP submit_uncertain",type(exc).__name__,flush=True)
    return "uncertain"

COIN_HISTORY="https://www.smile.one/customer/order"

def saldo_header(text):
    # Only the current balance label above order cards. No receipt values.
    header=re.split(r"(?i)todos os pedidos|all orders|id do pedido|order id|order time|uid/email|status\s*:",text,1)[0]
    header=" ".join(header.replace("\u200b","").split())
    if len(re.findall(r"(?i)\bsaldo\b",header))!=1:
        return None
    match=re.search(r"(?i)\bsaldo\s*[:：]?\s*(?:(?:smile\s*coin(?:\s*icon)?|🪙)\s*)?([0-9]{1,7}(?:[.,][0-9]{1,2})?)(?![\w.,%])",header)
    if not match or re.search(r"^\s*%",header[match.end():]):
        return None
    return match[1].replace(",",".")


def order_balance(page,deadline):
    # Same browser context as the verified Smile account. This reads money only.
    if deadline-time.monotonic()<1:
        return None
    hist=page.context.new_page()
    try:
        hist.goto(COIN_HISTORY,wait_until="domcontentloaded",timeout=min(4200,max(1,int((deadline-time.monotonic())*1000))))
        last=None
        for _ in range(8):
            if time.monotonic()>=deadline:
                break
            if hist.url.split("#")[0].split("?")[0].rstrip("/")!=COIN_HISTORY:
                print("SALDO_391 order_redirect",flush=True)
                return None
            val=saldo_header(hist.locator("body").inner_text(timeout=900))
            if val is not None and val==last:
                print("COIN balance_source saldo_header",flush=True)
                return val
            last=val
            hist.wait_for_timeout(200)
    except Exception as err:
        print("SALDO_391 order_read",type(err).__name__,flush=True)
    finally:
        hist.close()
    return None


def coin_read(page,account,deadline,refresh=False):
    # Authenticate separately. Saldo, UID and order data never establish identity.
    auth=None
    try:
        if refresh or page.url.split("#")[0].split("?")[0].rstrip("/")!=ACTIVATION:
            if deadline-time.monotonic()<1:
                return None
            auth=page.context.new_page()
            auth.goto(ACTIVATION,wait_until="domcontentloaded",timeout=min(4200,max(1,int((deadline-time.monotonic())*1000))))
            page=auth
        if not wait_activation(page,account):
            return None
        value=order_balance(page,deadline)
        if activation_status(page,account)!="verified":
            print("SALDO_391 identity_changed",flush=True)
            return None
        if value is not None:
            return value
        if time.monotonic()>=deadline:
            return None
        # Refresh the balance on a fresh GET, never reload a redemption POST.
        if not auth and page.url.split("#")[0].rstrip("/")!=ACTIVATION:
            return None
        value=read_brazil_balance(page.locator("body").inner_text(timeout=1000))
        if value is not None:
            print("COIN balance_source activation",flush=True)
        return value
    except Exception as err:
        print("SALDO_391 read_error",type(err).__name__,flush=True)
        return None
    finally:
        if auth is not None:
            auth.close()


def reconcile_coin(result, after, evidence):
    report={"status":result,"balance":after}
    before=evidence.get("before")
    amount=evidence.get("expected")
    if (result=="uncertain" and evidence.get("clicked") and evidence.get("review")
            and before is not None and after is not None and amount
            and Decimal(amount)>0 and Decimal(after)-Decimal(before)==Decimal(amount)):
        print("TOPUP exact_balance_increase",flush=True)
        report.update(status="balance_matched",before=before,credited=amount)
    return report

def coin_request(page,account,req,db):
    deadline=time.monotonic()+19
    evidence={}
    if req.get("check") is True and req.get("balanceOnly") is True:
        value=coin_read(page,account,deadline,refresh=True)
        return {"status":"ready","balance":value} if value is not None else "balance_unavailable"
    result=run_voucher(page,account,req,db,evidence)
    if isinstance(result,dict):
        if result.get("status")=="ready":
            result["balance"]=coin_read(page,account,deadline)
        return result
    if result in ("success","uncertain","invalid","duplicate"):
        after=coin_read(page,account,deadline,refresh=True)
        return reconcile_coin(result,after,evidence)
    return result


def topup_request(req):
    import sqlite3
    from playwright.sync_api import sync_playwright
    account=os.getenv("SMILE_TOPUP_EMAIL","").strip().lower()
    if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+",account) or not SESSION.is_file() or not DATA.is_dir():
        return "disabled"
    if type(req.get("check")) is not bool or type(req.get("update")) is not int or type(req.get("issued")) is not int or abs(time.time()-req["issued"])>90:
        return "expired"
    if not req["check"] and not re.fullmatch(r"[a-zA-Z0-9_-]{4,128}",req.get("code","")):
        return "form"
    if not MUTEX.acquire(blocking=False):
        return "busy"
    try:
        from contextlib import closing
        with closing(sqlite3.connect(DATA/"topup.sqlite3")) as db:
            db.execute("CREATE TABLE IF NOT EXISTS attempts(digest TEXT PRIMARY KEY,event INTEGER UNIQUE)")
            with sync_playwright() as pw:
                browser=pw.chromium.launch(headless=True)
                try:
                    ctx=browser.new_context(storage_state=str(SESSION),locale="pt-BR",viewport={"width":1280,"height":900})
                    return coin_request(ctx.new_page(),account,req,db)
                finally:
                    browser.close()
    finally:
        MUTEX.release()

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
            return self.reply(200, {"ok": True, "version":"NV_RECEIPT_LIVE_V2_5SLOT", "login_paused":STATE["paused_expired"], "session": any_session_exists(), "slots": available_slots(), "max_slots": SESSION_SLOTS, "live": LIVE, "busy": STATE["busy"], "last": STATE["last"]})
        return self.reply(404, {"ok": False})

    def do_POST(self):
        if self.path in ("/top-up","/top-up/retry-once"):
            key=os.getenv("NV_TOPUP_KEY","").strip()
            if not re.fullmatch("[a-f0-9]{64}",key) or key==TOKEN or not hmac.compare_digest(self.headers.get("Authorization",""),"Bearer "+key):
                return self.reply(401,{"ok":False})
            try:
                n=int(self.headers.get("Content-Length","0"))
                if not 0<n<=512:
                    return self.reply(400,{"ok":False})
                data=json.loads(self.rfile.read(n))
                data["recover"]=self.path=="/top-up/retry-once"
                if data["recover"] and (data.get("check") is not False or data.get("ownerConfirmed") is not True):
                    return self.reply(400,{"status":"ineligible"})
                print("TOPUP","check" if data.get("check") else "redeem",flush=True)
                result=topup_request(data)
            except Exception as exc:
                result="uncertain"
                print("TOPUP runner_exception",type(exc).__name__,flush=True)
            info=result if isinstance(result,dict) else {"status":result}
            print("TOPUP result",info["status"],flush=True)
            return self.reply(200,info)
        if not self.auth():
            return self.reply(401, {"ok": False})
        if self.path == "/wake":
            WAKE.set()
            return self.reply(202, {"ok": True})
        if self.path.startswith("/session"):
            try:
                parsed = urlparse(self.path)
                slot = None
                if parsed.query:
                    from urllib.parse import parse_qs
                    qs = parse_qs(parsed.query)
                    if "slot" in qs:
                        val = int(qs["slot"][0])
                        if not 1 <= val <= SESSION_SLOTS:
                            return self.reply(400, {"ok": False, "error": f"slot must be 1..{SESSION_SLOTS}"})
                        slot = val
                n = int(self.headers.get("Content-Length", "0"))
                if not 0 < n <= 2_000_000:
                    return self.reply(400, {"ok": False})
                state = clean_state(json.loads(self.rfile.read(n)))
                if not MUTEX.acquire(blocking=False):
                    return self.reply(409, {"ok": False, "error": "Busy"})
                try:
                    write_state(state, slot=slot)
                    STATE["paused_expired"] = False
                finally:
                    MUTEX.release()
                return self.reply(200, {"ok": True, "slot": slot or "default", "slots": available_slots()})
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
    for _slot in range(1, SESSION_SLOTS + 1):
        _raw = os.getenv(f"SMILE_COOKIES_{_slot}", "").strip()
        if _raw and not slot_write_path(_slot).is_file():
            try:
                _c_list = json.loads(_raw)
                _state = clean_state({"cookies": _c_list, "origins": []})
                write_state(_state, slot=_slot)
                print(f"Loaded SMILE_COOKIES_{_slot} into smile-session-{_slot}.json", flush=True)
            except Exception as _e:
                print(f"Cookie load error (slot {_slot}):", type(_e).__name__, flush=True)       

    print(f"NV_RECEIPT_LIVE_V2 PT_FIX2 TOPUP_BALANCE_364 NV_UNITS_38 WP_SEQ_381 FAST_WP_384 BACK_WP_385 COIN_386 RESUME_387 BALANCE_388 AUTO_389 ACCOUNT_390 SALDO_391 WP_392 CONFIG LIVE={LIVE} MAX_COIN={MAX_COIN} KEEP_ALIVE={KEEP_ALIVE_SECONDS}s SESSION={SESSION.is_file()}", flush=True)
    threading.Thread(target=worker, daemon=True).start()
    threading.Thread(target=keep_alive_loop, daemon=True).start()
    ThreadingHTTPServer(("0.0.0.0", int(os.getenv("PORT", "8080"))), Handler).serve_forever()