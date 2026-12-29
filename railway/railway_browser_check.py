"""Private, manually operated Railway browser test. Does not export auth data or run orders."""
import fcntl
import os
from pathlib import Path
import secrets
import select
import signal
import socket
import subprocess
import tempfile
import time

DATA = Path(os.getenv("RAILWAY_VOLUME_MOUNT_PATH", "/data"))
DISPLAY = ":97"
VNC_PORT = 5907
WEB_PORT = 6087

def wait_ready(proc, probe, name):
    for _ in range(80):
        if proc.poll() is not None:
            raise RuntimeError(name + " exited before readiness")
        if probe():
            return
        time.sleep(.25)
    raise RuntimeError(name + " did not become ready")

def port_ready(port):
    try:
        with socket.create_connection(("127.0.0.1", port), timeout=.2):
            return True
    except OSError:
        return False

def main():
    from playwright.sync_api import sync_playwright, Error
    os.umask(0o077)
    if not DATA.is_dir() or not os.path.ismount(DATA):
        raise SystemExit("Persistent volume not confirmed. Check the Railway volume mount path.")
    if os.getenv("LIVE_BUY") == "YES":
        raise SystemExit("Set Railway LIVE_BUY to NO before the private browser test.")
    profile = DATA / "railway-browser-test-profile"
    profile.mkdir(mode=0o700, exist_ok=True)
    os.chmod(profile, 0o700)
    with (DATA / "railway-browser-test.lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise SystemExit("Another private browser test is running.")
        if port_ready(VNC_PORT) or port_ready(WEB_PORT):
            raise SystemExit("Private test port is already in use.")
        with tempfile.TemporaryDirectory(prefix="nuvora-browser-") as tmp:
            auth = Path(tmp) / "Xauthority"
            auth.touch(mode=0o600)
            env = dict(os.environ, DISPLAY=DISPLAY, XAUTHORITY=str(auth))
            subprocess.run(["xauth", "-f", str(auth), "add", DISPLAY,
                            "MIT-MAGIC-COOKIE-1", secrets.token_hex(16)], check=True)
            procs = []
            def start(args, name):
                log = open(Path(tmp) / (name + ".log"), "wb")
                try:
                    p = subprocess.Popen(args, env=env, stdout=log, stderr=log)
                finally:
                    log.close()
                procs.append(p)
                return p
            try:
                x = start(["Xvfb", DISPLAY, "-screen", "0", "1280x800x24",
                           "-nolisten", "tcp", "-auth", str(auth)], "display")
                wait_ready(x, lambda: subprocess.run(["xdpyinfo"], env=env,
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode == 0, "Display")
                start(["openbox"], "window-manager")
                v = start(["x11vnc", "-display", DISPLAY, "-auth", str(auth),
                           "-localhost", "-listen", "127.0.0.1", "-rfbport", str(VNC_PORT),
                           "-forever", "-nopw", "-shared"], "vnc")
                wait_ready(v, lambda: port_ready(VNC_PORT), "Private VNC")
                w = start(["websockify", "--web=/usr/share/novnc",
                           "127.0.0.1:" + str(WEB_PORT),
                           "127.0.0.1:" + str(VNC_PORT)], "web")
                wait_ready(w, lambda: port_ready(WEB_PORT), "Private web viewer")
                with sync_playwright() as pw:
                    ctx = pw.chromium.launch_persistent_context(
                        str(profile), headless=False, env=env, locale="pt-BR",
                        viewport={"width": 1280, "height": 800})
                    try:
                        page = ctx.pages[0] if ctx.pages else ctx.new_page()
                        try:
                            page.goto("https://www.smile.one/", wait_until="domcontentloaded", timeout=30000)
                        except Error:
                            print("Open the site manually in the visible browser if needed.")
                        print("PRIVATE BROWSER READY (SSH tunnel only)")
                        print("Open http://127.0.0.1:6087/vnc.html?autoconnect=true&resize=scale on your device.")
                        print("Sign in manually if offered by the site. Stop if security verification rejects the browser.")
                        print("Do not place any orders. Enter here to end the test, or it closes after 15 minutes.")
                        select.select([0], [], [], 900)
                    finally:
                        try:
                            ctx.close()
                        except Error:
                            pass
                print("Browser closed. Profile stays on this Railway volume. Runner is unchanged.")
            finally:
                for p in reversed(procs):
                    if p.poll() is None:
                        p.terminate()
                for p in reversed(procs):
                    try:
                        p.wait(timeout=3)
                    except subprocess.TimeoutExpired:
                        p.kill()
                        p.wait()

def stop_test(signum, frame):
    raise KeyboardInterrupt

if __name__ == "__main__":
    signal.signal(signal.SIGHUP, stop_test)
    signal.signal(signal.SIGTERM, stop_test)
    try:
        main()
    except KeyboardInterrupt:
        print("Private browser test interrupted.")
    except RuntimeError as exc:
        raise SystemExit(str(exc))
