#!/usr/bin/env python3
"""Groovy: stream a music folder. Usage: SIDEWAVE_CODE=... python server.py [folder]"""
import email.utils, hashlib, hmac, json, os, random, re, secrets, subprocess, sys, threading, time
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from http.cookies import SimpleCookie
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(sys.argv[1] if len(sys.argv) > 1 else "~/storage/shared/Music").expanduser()
CODE = os.environ.get("SIDEWAVE_CODE", "")  # invite code needed to sign up
ADMIN = os.environ.get("SIDEWAVE_ADMIN", "").strip().lower()  # username that sees all song requests
PORT = int(os.environ.get("PORT", 8000))
HOST = os.environ.get("HOST", "127.0.0.1")  # your Tailscale IP
PAGE = Path(__file__).with_name("index.html")
APPJS = Path(__file__).with_name("app.js")
TYPES = {".mp3": "audio/mpeg", ".m4a": "audio/mp4", ".aac": "audio/aac", ".ogg": "audio/ogg",
         ".opus": "audio/ogg", ".flac": "audio/flac", ".wav": "audio/wav"}
songs = {}
DATA = Path(__file__).with_name("data")
DB = DATA / "users.json"
db = {"users": {}, "sessions": {}, "requests": [], "meta": {}}
dblock = threading.Lock()
if DB.exists():
    db = json.loads(DB.read_text())
db.setdefault("requests", [])
db.setdefault("meta", {})

def save_db():
    DATA.mkdir(mode=0o700, exist_ok=True)
    tmp = DB.with_suffix(".tmp")
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)  # owner-only file
    with os.fdopen(fd, "w") as f:
        json.dump(db, f)
    tmp.replace(DB)

fails = {}
flock = threading.Lock()

def too_many(key, limit=8, window=600):
    """True when this key has failed `limit` times in the last `window` seconds."""
    now = time.time()
    with flock:
        if len(fails) > 5000:
            for k in [k for k, v in fails.items() if not v or now - v[-1] > window]:
                del fails[k]
        hits = [t for t in fails.get(key, []) if now - t < window]
        fails[key] = hits
        return len(hits) >= limit

def note_fail(key):
    with flock:
        fails.setdefault(key, []).append(time.time())

CSP = ("default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; "
       "media-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'")

def hash_pw(pw, salt):
    return hashlib.scrypt(pw.encode(), salt=salt, n=2**14, r=8, p=1, dklen=32).hex()

def clean_library(d):
    ids = lambda l: [i for i in l if isinstance(i, str) and len(i) <= 32][:5000] if isinstance(l, list) else []
    lists = {}
    if isinstance(d.get("playlists"), dict):
        for name, l in list(d["playlists"].items())[:50]:
            if isinstance(name, str) and 1 <= len(name) <= 40 and not name.startswith("__"):
                lists[name] = ids(l)
    return {"liked": ids(d.get("liked")), "playlists": lists, "recent": ids(d.get("recent"))[:30]}

CACHE = Path(__file__).with_name("cache")
LOCK = threading.Lock()  # one conversion at a time, to spare the phone

def low_copy(key, source):
    """Return a 64 kbps copy, converting on first request."""
    CACHE.mkdir(exist_ok=True)
    out = CACHE / f"{key}-{int(source.stat().st_mtime)}.m4a"
    with LOCK:
        if not out.exists():
            tmp = out.with_suffix(".part")
            subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(source), "-vn",
                            "-c:a", "aac", "-b:a", "64k", "-movflags", "+faststart",
                            "-f", "mp4", str(tmp)], check=True, timeout=600)
            tmp.replace(out)
    return out

def split_artists(v):
    seen, out = set(), []
    for x in re.split(r"\s*,\s*", str(v)):
        x = x.strip()[:60]
        if x and x.lower() not in seen:
            seen.add(x.lower())
            out.append(x)
    return out[:8]

def meta(p):
    """Title and artists from 'Artist, Artist - Title.mp3', else the folder name."""
    if " - " in p.stem:
        a, t = (x.strip() for x in p.stem.split(" - ", 1))
        if split_artists(a) and t:
            return {"t": t, "as": split_artists(a), "al": ""}
    return {"t": p.stem, "as": [p.parent.name if p.parent != ROOT else "Unknown artist"], "al": ""}

def song_item(k, p):
    m, o = meta(p), db["meta"].get(k, {})
    if o.get("t"):
        m["t"] = o["t"]
    if o.get("as"):
        m["as"] = o["as"]
    elif o.get("a"):  # older edits stored one artist string
        m["as"] = split_artists(o["a"]) or m["as"]
    if "al" in o:
        m["al"] = o["al"]
    return {"id": k, "t": m["t"], "as": m["as"], "a": ", ".join(m["as"]), "al": m["al"]}

def scan():
    found = {}
    for p in sorted(ROOT.rglob("*"), key=lambda p: p.name.lower()):
        if p.suffix.lower() in TYPES and p.is_file() and p.resolve().is_relative_to(ROOT.resolve()):
            key = hashlib.sha1(str(p.relative_to(ROOT)).encode()).hexdigest()[:16]
            found[key] = p
    songs.clear()
    songs.update(found)
    out = [song_item(k, p) for k, p in found.items()]
    return sorted(out, key=lambda s: (s["as"][0].lower(), s["al"].lower(), s["t"].lower()))

# ---- listening parties (kept in memory; they end when the server stops) ----
parties = {}
sessions = {}  # per-user 'Play on' session, same shape as a party
udevs = {}     # per-user devices that are online
plock = threading.Condition()  # also wakes phones that are waiting for a change
CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"

def p_pos(p, now):
    return p["pos"] + (now - p["ts"] if p["playing"] else 0)

def p_push(p):
    if p["song"]:
        p["history"] = (p["history"] + [p["song"]])[-50:]

def p_pick_shuffle(p):
    """1) every song of the chosen list once, 2) then random songs from the whole library,
    3) when everything has played, start over. Never the same song twice in a row."""
    everything = list(songs)
    here = p["song"]
    fresh = lambda ids: [i for i in ids if i != here and i not in p["seen"]]
    c = fresh(p["pool"] or everything) or fresh(everything)
    if not c:
        p["seen"] = {here} if here else set()
        c = [i for i in everything if i != here] or everything
    return random.choice(c) if c else None

def p_advance(p, at):
    nxt = p["queue"].pop(0) if p["queue"] else (p_pick_shuffle(p) if p["shuffle"] else None)
    if nxt:
        p_push(p)
        p["seen"].add(nxt)
        p.update(song=nxt, pos=0.0, ts=at, playing=True, dur=None)
    else:
        p.update(pos=0.0, ts=at, playing=False)

def p_next(p, now):
    p_advance(p, now)

def p_pool(p, lst):
    if isinstance(lst, list):
        pool = [i for i in lst if isinstance(i, str) and i in songs][:2000]
        if pool != p["pool"]:
            p["pool"], p["seen"] = pool, ({p["song"]} if p["song"] else set())  # the song playing now counts as played

def p_new(code, host, members, player, now, mode="all"):
    return {"code": code, "host": host, "members": members, "player": player, "song": None, "playing": False,
            "pos": 0.0, "ts": now, "dur": None, "queue": [], "history": [], "born": now,
            "shuffle": False, "pool": [], "seen": set(), "sk": 0, "mode": mode}

def p_tick(p, now):
    # fallback only: the playing phone normally reports "ended" first (see p_act)
    while p["playing"] and p["dur"] and p_pos(p, now) >= p["dur"] + 1.5:
        p_advance(p, p["ts"] + p["dur"] + 1.5 - p["pos"])

def p_leave(p, u):
    p["members"].pop(u, None)
    if not p["members"]:
        parties.pop(p["code"], None)
    elif p["host"] == u:
        p["host"] = next(iter(p["members"]))

def p_reap(now):
    for p in list(parties.values()):
        for u, m in list(p["members"].items()):
            if now - max(v["seen"] for v in m["dev"].values()) > 60:
                p_leave(p, u)
        if p["code"] in parties and now - p["born"] > 43200:
            parties.pop(p["code"], None)

def p_touch_m(m, dev, name, now, low=None):
    for i in [i for i, v in m["dev"].items() if now - v["seen"] > 300]:
        del m["dev"][i]
    if dev not in m["dev"] and len(m["dev"]) >= 5:
        del m["dev"][min(m["dev"], key=lambda i: m["dev"][i]["seen"])]
    old = m["dev"].get(dev, {})
    m["dev"][dev] = {"name": name, "seen": now, "low": old.get("low", False) if low is None else bool(low)}

def p_touch(p, u, dev, name, now, low=None):
    p_touch_m(p["members"].setdefault(u, {"dev": {}}), dev, name, now, low)

def p_devices(p, now):
    """Every phone currently in the party, keyed 'user:device'."""
    return {f"{u}:{i}": (u, v) for u, m in p["members"].items() for i, v in m["dev"].items() if now - v["seen"] < 12}

def p_player(p, now):
    """The ONE device that plays audio. Falls back to the host's, then any, if it disappears."""
    devs = p_devices(p, now)
    if p["player"] in devs or not devs:
        return p["player"]
    pool = [k for k, (u, v) in devs.items() if u == p["host"]] or list(devs)
    p["player"] = max(pool, key=lambda k: devs[k][1]["seen"])
    return p["player"]

def p_start(p, sid, now, push=True):
    if push:
        p_push(p)
    p["seen"].add(sid)
    p.update(song=sid, pos=0.0, ts=now, playing=True, dur=None)

def p_act(p, u, a, now, key=""):
    k = a.get("act")
    if k == "ended":  # only the phone that is playing may say a song finished, and only once
        if (p["mode"] == "all" or key == p_player(p, now)) and a.get("sid") == p["song"] and p["playing"] and p_pos(p, now) >= 1:
            p_next(p, now)
        return None
    if k == "queue":
        sid = a.get("id")
        if sid not in songs:
            return "Unknown song"
        if p["song"] is None:
            return p_start(p, sid, now)
        if len(p["queue"]) >= 50:
            return "The queue is full"
        p["queue"].append(sid)
        return None
    if k == "shuffle":
        on = bool(a.get("on"))
        if on and not p["shuffle"]:
            p["seen"] = {p["song"]} if p["song"] else set()
        p["shuffle"] = on
        p_pool(p, a.get("list"))
        return None
    if k == "mode":
        p["mode"] = "one" if a.get("value") == "one" else "all"
        return None
    if k == "device":
        if str(a.get("dev")) in p_devices(p, now):
            p["player"] = str(a["dev"])
            p["mode"] = "one"  # choosing one phone means: only that phone plays
            return None
        return "That phone is not available"
    pos = p_pos(p, now)
    if k == "play" and p["song"]:
        if p["dur"] and pos >= p["dur"]:
            pos = 0.0
            p["sk"] += 1
        p.update(pos=pos, ts=now, playing=True)
    elif k == "pause":
        p.update(pos=pos, ts=now, playing=False)
    elif k in ("seek", "skip"):
        try:
            x = float(a.get("pos" if k == "seek" else "by"))
        except (TypeError, ValueError):
            return "Bad value"
        t = max(0.0, x) if k == "seek" else pos + max(-600.0, min(600.0, x))
        if p["dur"] and t >= p["dur"] - (0 if k == "skip" else 0.5):
            p_next(p, now)
        else:
            p.update(pos=min(max(t, 0.0), p["dur"]) if p["dur"] else max(t, 0.0), ts=now)
            p["sk"] += 1
    elif k == "set":
        if a.get("id") not in songs:
            return "Unknown song"
        p_pool(p, a.get("list"))
        p_start(p, a["id"], now)
    elif k == "next" and p["song"]:
        p_next(p, now)
    elif k == "prev" and p["song"]:
        if pos > 3 or not p["history"]:
            p.update(pos=0.0, ts=now)
            p["sk"] += 1
        else:
            before = p["history"].pop()
            p["queue"] = ([p["song"]] + p["queue"])[:50]
            p_start(p, before, now, push=False)
    elif k not in ("play", "pause", "next", "prev"):
        return "Unknown action"
    return None

def p_view(p, u, now):
    devs = p_devices(p, now)
    return {"now": now, "code": p["code"], "host": p["host"], "song": p["song"], "playing": p["playing"],
            "pos": p["pos"], "ts": p["ts"], "dur": p["dur"], "queue": p["queue"], "members": list(p["members"]),
            "player": p_player(p, now), "shuffle": p["shuffle"], "solo": bool(p.get("solo")), "sk": p["sk"], "mode": p["mode"],
            "devices": [{"id": k, "user": uu, "name": v["name"]} for k, (uu, v) in devs.items()]}

def sig_of(obj):
    o = {k: v for k, v in obj.items() if k not in ("now", "sig")}
    return hashlib.md5(json.dumps(o, sort_keys=True).encode()).hexdigest()[:12]

def p_out(p, u, now):
    v = p_view(p, u, now)
    v["sig"] = sig_of(v)
    return v

def sess_out(u, m, now, pc=None):
    p = sessions.get(u)
    mine = [{"id": f"{u}:{i}", "user": u, "name": v["name"]} for i, v in m["dev"].items() if now - v["seen"] < 12]
    ses = p_out(p, u, now) if p else None
    return {"now": now, "devices": mine, "session": ses, "party": pc,
            "sig": sig_of({"devices": mine, "s": ses and ses["sig"], "pc": pc})}

def wait_s(d):
    """How long (0-4 s) this request may wait for something to change. Never when it carries an action."""
    try:
        w = float(d.get("wait") or 0)
    except (TypeError, ValueError):
        w = 0
    return 0 if d.get("do") else max(0.0, min(w, 4.0))

def warm_low(sid):
    f = songs.get(sid)
    if f:
        try:
            low_copy(sid, f)
        except Exception:
            pass

def p_warm(p, now):
    """If anyone here listens on Low, convert the current and next song now so switching is instant."""
    if not any(v.get("low") and now - v["seen"] < 30 for m in p["members"].values() for v in m["dev"].values()):
        return
    for sid in ([p["song"]] if p["song"] else []) + p["queue"][:1]:
        threading.Thread(target=warm_low, args=(sid,), daemon=True).start()

class Handler(BaseHTTPRequestHandler):
    server_version = "Groovy"
    sys_version = ""
    timeout = 30  # drop slow or stalled connections

    def end_headers(self):
        for k, v in (("Content-Security-Policy", CSP), ("X-Content-Type-Options", "nosniff"),
                     ("X-Frame-Options", "DENY"), ("Referrer-Policy", "no-referrer"),
                     ("Cross-Origin-Opener-Policy", "same-origin"), ("Cross-Origin-Resource-Policy", "same-origin"),
                     ("Permissions-Policy", "camera=(), microphone=(), geolocation=()")):
            self.send_header(k, v)
        if self.headers.get("X-Forwarded-Proto") == "https":
            self.send_header("Strict-Transport-Security", "max-age=31536000")
        super().end_headers()

    def ip(self):
        a = self.client_address[0]
        if a in ("127.0.0.1", "::1"):  # behind the tunnel on this phone
            fwd = self.headers.get("X-Forwarded-For", "").split(",")[-1]  # Tailscale Funnel appends the real visitor last
            return (fwd.strip() or a)[:45]
        return a

    def same_origin(self):
        o = self.headers.get("Origin")
        return not o or urlparse(o).netloc == self.headers.get("Host")
    def user(self):
        token = SimpleCookie(self.headers.get("Cookie", "")).get("sw")
        if token:
            sess = db["sessions"].get(hashlib.sha256(token.value.encode()).hexdigest())
            acct = db["users"].get(sess["u"]) if sess else None
            if sess and sess["exp"] > time.time() and acct and not acct.get("disabled"):
                return sess["u"]
        return None

    def need_user(self):
        u = self.user()
        if not u:
            self.send_json({"error": "Please sign in"}, 401)
        return u

    def body(self):
        try:
            n = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            return None
        if not 0 <= n <= 65536 or "application/json" not in self.headers.get("Content-Type", ""):
            return None
        try:
            d = json.loads(self.rfile.read(n) or b"{}")
            return d if isinstance(d, dict) else None
        except ValueError:
            return None

    def send_json(self, obj, code=200, cookie=None):
        body = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        if cookie:
            https = "; Secure" if self.headers.get("X-Forwarded-Proto") == "https" else ""
            self.send_header("Set-Cookie", f"sw={cookie[0]}; Max-Age={cookie[1]}; Path=/; HttpOnly; SameSite=Lax{https}")
        self.end_headers()
        try:
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass  # the phone went away while waiting

    def fail(self, msg, code=400):
        self.send_json({"error": msg}, code)

    def start_session(self, name):
        token = secrets.token_urlsafe(32)
        now = time.time()
        with dblock:
            db["sessions"] = {k: v for k, v in db["sessions"].items() if v["exp"] > now}
            db["sessions"][hashlib.sha256(token.encode()).hexdigest()] = {"u": name, "exp": now + 30 * 86400}
            save_db()
        self.send_json({"user": name}, cookie=(token, 30 * 86400))

    def do_POST(self):
        path = self.path.split("?")[0]
        if not self.same_origin():
            return self.fail("Blocked", 403)
        d = self.body()
        if d is None:
            return self.fail("Bad request")
        if path == "/api/logout":
            token = SimpleCookie(self.headers.get("Cookie", "")).get("sw")
            if token:
                with dblock:
                    db["sessions"].pop(hashlib.sha256(token.value.encode()).hexdigest(), None)
                    save_db()
            return self.send_json({"ok": True}, cookie=("", 0))
        if path == "/api/songs/edit":
            return self.song_edit(d)
        if path.startswith("/api/session/"):
            return self.session_post(path, d)
        if path == "/api/profile":
            return self.profile_post(d)
        if path == "/api/password":
            return self.password_post(d)
        if path == "/api/admin/user":
            return self.admin_user_post(d)
        if path.startswith("/api/party/"):
            return self.party_post(path, d)
        if path.startswith("/api/requests"):
            return self.requests_post(path, d)
        name = str(d.get("username", "")).strip().lower()
        pw = str(d.get("password", ""))
        if path == "/api/signup":
            ip = self.ip()
            if too_many(("ip", ip)):
                return self.fail("Too many attempts. Try again in a few minutes.", 429)
            if not hmac.compare_digest(str(d.get("code", "")).encode(), CODE.encode()):
                note_fail(("ip", ip))
                print(f"Wrong invite code from {ip}")
                return self.fail("Wrong invite code", 403)
            if not re.fullmatch(r"[a-z0-9_]{3,20}", name):
                return self.fail("Username: 3-20 letters, numbers or _")
            if ADMIN and ADMIN not in db["users"] and name != ADMIN:
                return self.fail("Sign-ups open once the admin account exists", 403)
            if not 10 <= len(pw) <= 200 or name in pw.lower():
                return self.fail("Password: 10+ characters, not containing your username")
            with dblock:
                if name in db["users"]:
                    return self.fail("That username is taken", 409)
                salt = secrets.token_bytes(16)
                db["users"][name] = {"salt": salt.hex(), "hash": hash_pw(pw, salt), "liked": [], "playlists": {},
                                     "fn": "", "ln": "", "created": int(time.time()), "seen": int(time.time())}
                save_db()
            return self.start_session(name)
        if path == "/api/login":
            ip = self.ip()
            if too_many(("ip", ip)) or too_many(("user", name[:40]), 15):
                return self.fail("Too many attempts. Try again in a few minutes.", 429)
            u = db["users"].get(name)
            salt = bytes.fromhex(u["salt"]) if u else bytes(16)
            ok = hmac.compare_digest(hash_pw(pw, salt), u["hash"] if u else "0" * 64)
            if u and ok:
                if u.get("disabled"):
                    return self.fail("This account is suspended", 403)
                u["seen"] = int(time.time())
                return self.start_session(name)
            note_fail(("ip", ip))
            note_fail(("user", name[:40]))
            print(f"Failed login for '{name[:20]}' from {ip}")
            return self.fail("Wrong username or password", 401)
        self.send_error(404)

    def requests_post(self, path, d):
        name = self.need_user()
        if not name:
            return
        err = None
        with dblock:
            reqs = db["requests"]
            if path == "/api/requests":
                text = " ".join(str(d.get("text", "")).split())
                mine = [r for r in reqs if r["u"] == name and not r["done"]]
                if not 2 <= len(text) <= 120:
                    err = "Write 2-120 characters"
                elif len(mine) >= 5:
                    err = "You already have 5 open requests"
                elif len(reqs) >= 500:
                    err = "The request list is full right now"
                elif any(r["t"].lower() == text.lower() for r in mine):
                    err = "You already requested that"
                else:
                    reqs.append({"id": secrets.token_hex(4), "u": name, "t": text, "ts": int(time.time()), "done": False})
            elif path in ("/api/requests/done", "/api/requests/delete"):
                r = next((r for r in reqs if r["id"] == str(d.get("id", ""))), None)
                is_admin = bool(ADMIN) and name == ADMIN
                if not r or not (is_admin or (r["u"] == name and path.endswith("delete"))):
                    err = "Not allowed"
                elif path.endswith("delete"):
                    reqs.remove(r)
                else:
                    r["done"] = bool(d.get("done"))
            else:
                return self.send_error(404)
            if not err:
                save_db()
        if err:
            return self.fail(err)
        self.send_json({"ok": True})

    def song_edit(self, d):
        name = self.need_user()
        if not name:
            return
        if not ADMIN or name != ADMIN:
            return self.fail("Only the admin can edit songs", 403)
        sid = str(d.get("id", ""))
        if sid not in songs:
            return self.fail("Unknown song", 404)
        clean = lambda v: " ".join(str(v or "").split())[:80]
        arts = d.get("artists", d.get("artist", ""))
        arts = split_artists(", ".join(map(str, arts)) if isinstance(arts, list) else arts)
        t, al = clean(d.get("title")), clean(d.get("album"))
        with dblock:
            if d.get("reset") or not (t or arts or al):
                db["meta"].pop(sid, None)
            else:
                e = {"al": al}
                if t:
                    e["t"] = t
                if arts:
                    e["as"] = arts
                db["meta"][sid] = e
            save_db()
        self.send_json({"ok": True})

    def session_post(self, path, d):
        """The account's own 'Play on a device' session (like Spotify Connect)."""
        u = self.need_user()
        if not u:
            return
        now = time.time()
        dev = str(d.get("dev", ""))[:40]
        name = " ".join(str(d.get("name", "Browser")).split())[:30] or "Browser"
        if not dev:
            return self.fail("Bad request")
        low = d.get("low")
        err, out = None, None
        with plock:
            m = udevs.setdefault(u, {"dev": {}})
            pc = lambda: next((x["code"] for x in parties.values() if u in x["members"] and dev in x["members"][u]["dev"]), None)
            before = sess_out(u, m, now, pc())["sig"]
            p_touch_m(m, dev, name, now, low)
            p = sessions.get(u)
            if p and not any(now - v["seen"] < 60 for v in m["dev"].values()):
                sessions.pop(u, None)
                p = None
            mine = sess_out(u, m, now, pc())["devices"]
            if path == "/api/session/sync":
                msg = None
                if p:
                    p_tick(p, now)
                    a = d.get("do")
                    msg = p_act(p, u, a, now, f"{u}:{dev}") if isinstance(a, dict) else None
                    sid, dur = d.get("sid"), d.get("dur")
                    if (p["dur"] is None and sid == p["song"] and isinstance(dur, (int, float)) and 5 < dur < 7200
                            and (p["mode"] == "all" or p_player(p, now) == f"{u}:{dev}")):
                        p["dur"] = float(dur)
                    p_tick(p, now)
                after = sess_out(u, m, now, pc())["sig"]
                if after != before:
                    plock.notify_all()
                    if p:
                        p_warm(p, now)
                if msg:
                    err = (msg, 403)
                else:
                    wait = wait_s(d)
                    if wait and d.get("sig") == after:  # hold the request until something changes
                        end = time.time() + wait
                        while end - time.time() > 0:
                            plock.wait(min(end - time.time(), 1.0))
                            t2 = time.time()
                            p_touch_m(m, dev, name, t2, low)
                            if sessions.get(u):
                                p_tick(sessions[u], t2)
                            if sess_out(u, m, t2, pc())["sig"] != after:
                                break
                        now = time.time()
                    out = sess_out(u, m, now, pc())
            elif path == "/api/session/transfer":
                target, song = str(d.get("target", "")), d.get("song")
                try:
                    pos = max(0.0, float(d.get("pos") or 0))
                except (TypeError, ValueError):
                    pos = 0.0
                if target not in {x["id"] for x in mine}:
                    err = ("That device is not online", 404)
                elif song not in songs:
                    err = ("Pick a song first", 400)
                else:
                    p = sessions[u] = p_new("", u, {u: m}, target, now, "one")
                    p.update(song=song, pos=pos, ts=now, playing=bool(d.get("playing")), solo=True)
                    p_warm(p, now)
                    plock.notify_all()
                    out = sess_out(u, m, now, pc())
            elif path == "/api/session/end":
                sessions.pop(u, None)
                plock.notify_all()
                out = {"ok": True}
            else:
                return self.send_error(404)
        if err:
            return self.fail(*err)
        self.send_json(out)

    def profile_post(self, d):
        name = self.need_user()
        if not name:
            return
        clean = lambda v: " ".join(str(v or "").split())[:30]
        fn, ln = clean(d.get("first")), clean(d.get("last"))
        new = str(d.get("username") or name).strip().lower()
        err = None
        with plock, dblock:
            if new != name:
                if name == ADMIN:
                    err = "The admin username is set when the server starts"
                elif not re.fullmatch(r"[a-z0-9_]{3,20}", new):
                    err = "Username: 3-20 letters, numbers or _"
                elif new in db["users"]:
                    err = "That username is taken"
                elif any(name in x["members"] for x in parties.values()):
                    err = "Leave your party before changing your username"
            if not err:
                u = db["users"][name]
                u["fn"], u["ln"] = fn, ln
                if new != name:
                    db["users"][new] = db["users"].pop(name)
                    for sess in db["sessions"].values():
                        if sess["u"] == name:
                            sess["u"] = new
                    for r in db["requests"]:
                        if r["u"] == name:
                            r["u"] = new
                    sessions.pop(name, None)
                    udevs.pop(name, None)
                save_db()
        if err:
            return self.fail(err)
        self.send_json({"ok": True, "username": new})

    def password_post(self, d):
        name = self.need_user()
        if not name:
            return
        ip = self.ip()
        if too_many(("ip", ip)) or too_many(("user", name)):
            return self.fail("Too many attempts. Try again in a few minutes.", 429)
        u = db["users"][name]
        cur, new = str(d.get("current", "")), str(d.get("new", ""))
        if not hmac.compare_digest(hash_pw(cur, bytes.fromhex(u["salt"])), u["hash"]):
            note_fail(("ip", ip))
            note_fail(("user", name))
            return self.fail("Your current password is wrong", 403)
        if not 10 <= len(new) <= 200 or name in new.lower():
            return self.fail("New password: 10+ characters, not containing your username")
        token = SimpleCookie(self.headers.get("Cookie", "")).get("sw")
        keep = hashlib.sha256(token.value.encode()).hexdigest() if token else ""
        with dblock:
            salt = secrets.token_bytes(16)
            u["salt"], u["hash"] = salt.hex(), hash_pw(new, salt)
            db["sessions"] = {k: v for k, v in db["sessions"].items() if v["u"] != name or k == keep}  # sign out other devices
            save_db()
        self.send_json({"ok": True})

    def admin_user_post(self, d):
        name = self.need_user()
        if not name:
            return
        if not ADMIN or name != ADMIN:
            return self.fail("Admins only", 403)
        target, action = str(d.get("user", "")).strip().lower(), d.get("action")
        if target not in db["users"]:
            return self.fail("No such user", 404)
        if target == name:
            return self.fail("Use your profile page for your own account")
        if action == "reset":
            pw = str(d.get("password", ""))
            if not 10 <= len(pw) <= 200 or target in pw.lower():
                return self.fail("Password: 10+ characters, not containing the username")
        elif action not in ("disable", "enable", "delete"):
            return self.fail("Unknown action")
        if action in ("disable", "delete"):  # kick them out of any live party or session
            with plock:
                for p in list(parties.values()):
                    if target in p["members"]:
                        p_leave(p, target)
                sessions.pop(target, None)
                udevs.pop(target, None)
        with dblock:
            u = db["users"][target]
            if action == "reset":
                salt = secrets.token_bytes(16)
                u["salt"], u["hash"] = salt.hex(), hash_pw(pw, salt)
            elif action == "enable":
                u.pop("disabled", None)
            elif action == "disable":
                u["disabled"] = True
            elif action == "delete":
                del db["users"][target]
                db["requests"] = [r for r in db["requests"] if r["u"] != target]
            if action != "enable":
                db["sessions"] = {k: v for k, v in db["sessions"].items() if v["u"] != target}
            save_db()
        self.send_json({"ok": True})

    def party_post(self, path, d):
        u = self.need_user()
        if not u:
            return
        now = time.time()
        dev = str(d.get("dev", ""))[:40]
        name = " ".join(str(d.get("name", "Browser")).split())[:30] or "Browser"
        low = d.get("low")
        err, out = None, None
        with plock:
            p_reap(now)
            p = next((x for x in parties.values() if u in x["members"]), None)
            if path in ("/api/party/create", "/api/party/join", "/api/party/sync") and not dev:
                err = ("Bad request", 400)
            elif path == "/api/party/create":
                if len(parties) >= 20:
                    err = ("Too many parties right now. Try later.", 429)
                else:
                    if p:
                        p_leave(p, u)
                    code = "".join(secrets.choice(CODE_CHARS) for _ in range(6))
                    p = parties[code] = p_new(code, u, {}, f"{u}:{dev}", now, "one" if d.get("mode") == "one" else "all")
                    song = d.get("song")
                    if song in songs:  # keep playing the song the host is listening to right now
                        try:
                            pos = max(0.0, float(d.get("pos") or 0))
                        except (TypeError, ValueError):
                            pos = 0.0
                        p.update(song=song, pos=pos, ts=now, playing=bool(d.get("playing")), seen={song})
                    sessions.pop(u, None)  # the party takes over from any "Play on" session
                    p_touch(p, u, dev, name, now, low)
                    p_warm(p, now)
                    out = p_out(p, u, now)
            elif path == "/api/party/join":
                ip = self.ip()
                q = parties.get(str(d.get("code", "")).strip().upper()[:6])
                if too_many(("ip", ip)):
                    err = ("Too many attempts. Try again in a few minutes.", 429)
                elif not q:
                    note_fail(("ip", ip))
                    err = ("Party not found", 404)
                elif u not in q["members"] and len(q["members"]) >= 30:
                    err = ("This party is full", 409)
                else:
                    if p and p is not q:
                        p_leave(p, u)
                    sessions.pop(u, None)
                    p_touch(q, u, dev, name, now, low)
                    out = p_out(q, u, now)
            elif path in ("/api/party/leave", "/api/party/end"):
                if p and path.endswith("end") and p["host"] == u:
                    parties.pop(p["code"], None)
                elif p:
                    p_leave(p, u)
                out = {"ok": True}
            elif path == "/api/party/sync":
                if not p:
                    err = ("Not in a party", 404)
                else:
                    before = p_out(p, u, now)["sig"]
                    p_touch(p, u, dev, name, now, low)
                    p_tick(p, now)
                    a = d.get("do")
                    msg = p_act(p, u, a, now, f"{u}:{dev}") if isinstance(a, dict) else None
                    sid, dur = d.get("sid"), d.get("dur")
                    if (p["dur"] is None and sid == p["song"] and isinstance(dur, (int, float)) and 5 < dur < 7200
                            and (p["mode"] == "all" or p_player(p, now) == f"{u}:{dev}")):
                        p["dur"] = float(dur)
                    p_tick(p, now)
                    after = p_out(p, u, now)["sig"]
                    if after != before:
                        plock.notify_all()
                        p_warm(p, now)
                    if msg:
                        err = (msg, 403)
                    else:
                        wait = wait_s(d)
                        if wait and d.get("sig") == after:  # hold the request until something changes
                            end = time.time() + wait
                            while end - time.time() > 0:
                                plock.wait(min(end - time.time(), 1.0))
                                t2 = time.time()
                                if parties.get(p["code"]) is not p or u not in p["members"]:
                                    break
                                p_touch(p, u, dev, name, t2, low)
                                p_tick(p, t2)
                                if p_out(p, u, t2)["sig"] != after:
                                    break
                            now = time.time()
                        if parties.get(p["code"]) is not p or u not in p["members"]:
                            err = ("The party ended", 404)
                        else:
                            out = p_out(p, u, now)
            else:
                return self.send_error(404)
            if path != "/api/party/sync":
                plock.notify_all()
        if err:
            return self.fail(*err)
        self.send_json(out)

    def do_PUT(self):
        if self.path != "/api/library":
            return self.send_error(404)
        if not self.same_origin():
            return self.fail("Blocked", 403)
        name = self.need_user()
        d = self.body()
        if name and d is None:
            return self.fail("Bad request")
        if name:
            with dblock:
                db["users"][name].update(clean_library(d))
                save_db()
            self.send_json({"ok": True})

    def do_GET(self):
        path, _, query = self.path.partition("?")
        if path == "/":
            return self.reply(PAGE.read_bytes(), "text/html; charset=utf-8")
        if path == "/app.js":
            return self.reply(APPJS.read_bytes(), "text/javascript; charset=utf-8")
        name = self.need_user()
        if not name:
            return
        if path == "/api/me":
            u = db["users"][name]
            self.send_json({"user": name, "admin": bool(ADMIN) and name == ADMIN,
                            "liked": u["liked"], "playlists": u["playlists"], "recent": u.get("recent", []),
                            "fn": u.get("fn", ""), "ln": u.get("ln", "")})
        elif path == "/api/admin/users":
            if not ADMIN or name != ADMIN:
                return self.fail("Admins only", 403)
            self.send_json(sorted(({"u": k, "fn": v.get("fn", ""), "ln": v.get("ln", ""), "created": v.get("created", 0),
                                    "seen": v.get("seen", 0), "disabled": bool(v.get("disabled")),
                                    "playlists": len(v.get("playlists", {}))} for k, v in db["users"].items()),
                                  key=lambda x: x["u"]))
        elif path == "/api/requests":
            mine = [r for r in db["requests"] if name == ADMIN or r["u"] == name]
            self.send_json(sorted(mine, key=lambda r: -r["ts"]))
        elif path == "/api/songs":
            self.send_json(scan())
        elif path.startswith("/song/") and path[6:] in songs:
            file = songs[path[6:]]
            if query == "q=low":
                try:
                    file = low_copy(path[6:], file)
                except (OSError, subprocess.SubprocessError) as e:
                    print("Conversion failed, sending original:", e)
            self.stream(file)
        else:
            self.send_error(404)

    def reply(self, body, ctype):
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def stream(self, file):
        size = file.stat().st_size
        start, end, status = 0, size - 1, 200
        rng = self.headers.get("Range", "")
        if rng.startswith("bytes="):
            try:
                a, b = rng[6:].split(",")[0].split("-")
                if a:
                    start, end = int(a), min(int(b), end) if b else end
                else:
                    start = max(size - int(b), 0)
                status = 206
            except ValueError:
                pass
        if start > end:
            self.send_error(416)
            return
        mtime = int(file.stat().st_mtime)
        etag = f'"{size}-{mtime}"'
        if status == 200 and self.headers.get("If-None-Match") == etag:
            self.send_response(304)
            self.send_header("ETag", etag)
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        self.send_response(status)
        self.send_header("Content-Type", TYPES[file.suffix.lower()])
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("ETag", etag)
        self.send_header("Last-Modified", email.utils.formatdate(mtime, usegmt=True))
        self.send_header("Cache-Control", "private, max-age=3600")  # private: never stored by Cloudflare or shared caches
        self.send_header("Content-Length", str(end - start + 1))
        if status == 206:
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        self.end_headers()
        left = end - start + 1
        try:
            with file.open("rb") as f:
                f.seek(start)
                while left > 0:
                    chunk = f.read(min(65536, left))
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    left -= len(chunk)
        except (BrokenPipeError, ConnectionResetError):
            pass

class Server(ThreadingHTTPServer):
    daemon_threads = True
    slots = threading.BoundedSemaphore(192)  # cap simultaneous connections (each phone keeps one waiting request open)

    def process_request(self, request, client_address):
        if not self.slots.acquire(blocking=False):
            return request.close()
        super().process_request(request, client_address)

    def process_request_thread(self, request, client_address):
        try:
            super().process_request_thread(request, client_address)
        finally:
            self.slots.release()

if __name__ == "__main__":
    if len(CODE) < 6:
        sys.exit("Set SIDEWAVE_CODE (the invite code) to at least 6 characters.")
    if not ROOT.is_dir():
        sys.exit(f"Music folder not found: {ROOT}")
    print("Admin:", ADMIN or "(none set, nobody can see all requests)")
    threading.stack_size(512 * 1024)  # many small threads: each waiting phone holds one
    print(f"{len(scan())} songs. Open http://{HOST}:{PORT} ")
    Server((HOST, PORT), Handler).serve_forever()
