#!/usr/bin/env python3
"""AUX klima iPhone-on, szerver nelkul, az a-Shell mini appban.

    klima    megnyitja a feluletet

The protocol is a port of src/lib, itself based on github.com/maxmirazh33/aircore (MIT).
"""

import base64
import collections
import hashlib
import hmac
import http.server
import ipaddress
import json
import os
import re
import secrets
import select
import shutil
import socket
import subprocess
import sys
import threading
import time
import urllib.request
import zlib

UI = {}  # path: zlib + base64, filled in by build.py

DOCS = os.path.join(os.path.expanduser("~"), "Documents")
DATA = os.environ.get("KLIMA_DATA") or os.path.join(DOCS, ".klima.json")
WAIT = 3.0


class KlimaError(Exception):
    pass


LOG = collections.deque(maxlen=400)


def log(text):
    """For the log screen. Never pass a password or a passcode here."""
    LOG.append(time.strftime("%H:%M:%S ") + text)


# --- AES-128-CBC, so that nothing has to be installed -------------------------


def _tables():
    sbox, p, q = [0] * 256, 1, 1
    while True:
        p ^= (p << 1) & 0xFF ^ (0x1B if p & 0x80 else 0)
        q ^= q << 1
        q ^= q << 2
        q ^= q << 4
        q &= 0xFF
        q ^= 0x09 if q & 0x80 else 0
        x = q
        for n in range(1, 5):
            x ^= (q << n | q >> (8 - n)) & 0xFF
        sbox[p] = x ^ 0x63
        if p == 1:
            break
    sbox[0] = 0x63
    inverse = [0] * 256
    for i, v in enumerate(sbox):
        inverse[v] = i
    return sbox, inverse


SBOX, INVERSE = _tables()


def _mul(a, b):
    out = 0
    while b:
        if b & 1:
            out ^= a
        a = (a << 1) ^ (0x11B if a & 0x80 else 0)
        b >>= 1
    return out


def _round_keys(key):
    words, rcon = [list(key[i : i + 4]) for i in range(0, 16, 4)], 1
    for i in range(4, 44):
        w = list(words[-1])
        if i % 4 == 0:
            w = [SBOX[b] for b in w[1:] + w[:1]]
            w[0] ^= rcon
            rcon = _mul(rcon, 2)
        words.append([a ^ b for a, b in zip(words[-4], w)])
    return [[b for w in words[i : i + 4] for b in w] for i in range(0, 44, 4)]


def _mix(s, m):
    return [
        _mul(s[c + r], m[0]) ^ _mul(s[c + (r + 1) % 4], m[1]) ^ _mul(s[c + (r + 2) % 4], m[2]) ^ _mul(s[c + (r + 3) % 4], m[3])
        for c in range(0, 16, 4)
        for r in range(4)
    ]


def _encrypt_block(keys, block):
    s = [a ^ b for a, b in zip(block, keys[0])]
    for n in range(1, 11):
        s = [SBOX[s[(i + 4 * (i % 4)) % 16]] for i in range(16)]
        if n < 10:
            s = _mix(s, (2, 3, 1, 1))
        s = [a ^ b for a, b in zip(s, keys[n])]
    return bytes(s)


def _decrypt_block(keys, block):
    s = [a ^ b for a, b in zip(block, keys[10])]
    for n in range(9, -1, -1):
        s = [INVERSE[s[(i - 4 * (i % 4)) % 16]] for i in range(16)]
        s = [a ^ b for a, b in zip(s, keys[n])]
        if n:
            s = _mix(s, (14, 11, 13, 9))
    return bytes(s)


def _xor(a, b):
    return bytes(x ^ y for x, y in zip(a, b))


def cbc_encrypt(key, data, iv=bytes(16), pad=True):
    if pad:
        n = 16 - len(data) % 16
        data += bytes([n]) * n
    keys, out = _round_keys(key), b""
    for i in range(0, len(data), 16):
        iv = _encrypt_block(keys, _xor(data[i : i + 16], iv))
        out += iv
    return out


def cbc_decrypt(key, data, iv=bytes(16), pad=True):
    """The plain bytes, or None when they were not encrypted with this key."""
    if not data or len(data) % 16:
        return None
    keys, out = _round_keys(key), b""
    for i in range(0, len(data), 16):
        block = data[i : i + 16]
        out += _xor(_decrypt_block(keys, block), iv)
        iv = block
    if not pad:
        return out
    n = out[-1]
    return out[:-n] if 1 <= n <= 16 and out.endswith(bytes([n]) * n) else None


# --- messages and the frames of the unit --------------------------------------

REPLY, HELLO, PASSCODE, SESSION, DETAILS, MESSAGE = 0x1000, 2, 5, 7, 8, 11
SETTINGS, SENSOR = 0x11, 0x21
FIXED_SECRET = bytes.fromhex("31e6f76259c08feb78e0")


def md5(data):
    return hashlib.md5(data, usedforsecurity=False).digest()


def le16(n):
    return (n & 0xFFFF).to_bytes(2, "little")


def crc16(data):
    crc = 0xFFFF
    for byte in data:
        crc ^= byte << 8
        for _ in range(8):
            crc = (crc << 1 ^ (0x1021 if crc & 0x8000 else 0)) & 0xFFFF
    return crc


def pack(kind, serial, payload=b""):
    head = b"\xa5\xa5" + le16(len(payload) + 10) + le16(kind) + le16(serial) + payload
    return head + crc16(head).to_bytes(2, "big")


def unpack(m):
    if len(m) < 10 or m[:2] != b"\xa5\xa5" or int.from_bytes(m[2:4], "little") != len(m):
        return None
    if crc16(m[:-2]) != int.from_bytes(m[-2:], "big"):
        return None
    return int.from_bytes(m[4:6], "little"), int.from_bytes(m[6:8], "little"), m[8:-2]


def unit_frame(body):
    total = sum((body[i] << 8) + (body[i + 1] if i + 1 < len(body) else 0) for i in range(0, len(body), 2))
    total = (total >> 16) + (total & 0xFFFF)
    return bytes(body) + (~total & 0xFFFF).to_bytes(2, "big")


def read_frame(selector):
    return unit_frame(bytes([0xBB, 0, 6, 0x80, 0, 0, 2, 0, selector, 1]))


def is_answer(d, selector):
    return len(d) >= (34 if selector == SENSOR else 21) and d[0] == 0xBB and d[2] == 7 and d[9] == selector


MODES = {"auto": 0, "cool": 1, "dry": 2, "heat": 4, "fan_only": 6}
FANS = {"auto": 5, "low": 3, "medium": 2, "high": 1}
FLAGS = {  # name: byte, bit
    "power": (0x12, 5),
    "quiet": (0x0E, 7),
    "turbo": (0x0E, 6),
    "sleep": (0x0F, 2),
    "light": (0x14, 4),
    "health": (0x12, 1),
    "eco": (0x12, 3),
    "mildew": (0x14, 3),
    "clean": (0x12, 2),
}


def parse(d, sensor=None):
    def name(table, code):
        return next((k for k, v in table.items() if v == code), "auto")

    state = {k: bool(d[at] >> n & 1) for k, (at, n) in FLAGS.items()}
    room = None
    if sensor:
        room = round((sensor[0x0F] & 0x1F) + (32 if sensor[0x0F] > 63 else 0) + sensor[0x1F] / 10, 1)
    state.update(
        mode=name(MODES, d[0x0F] >> 5),
        fanSpeed=name(FANS, d[0x0D] >> 5),
        targetTemperature=8 + (d[0x0A] >> 3) + (0.5 if d[0x0C] >> 7 else 0),
        currentTemperature=room,
        swingVert=0 if d[0x0A] & 7 == 6 else d[0x0A] & 7,
        swingHor=1 if d[0x0B] >> 5 else 0,
    )
    return state


def write_frame(reported, change):
    """Starts from what the unit reported and changes only what was asked for; leaves the timer out."""
    p = bytearray(23)
    body = reported[: min(23, len(reported) - 2)]
    p[: len(body)] = body
    p[:10] = bytes([0xBB, 0, 6, 0x80, 0, 0, 0x0F, 0, 1, 1])
    p[0x0D] &= 0xE0
    p[0x0E] &= 0xC0
    p[0x12] &= 0x3F
    if not p[0x15] >> 7:
        p[0x15] = 0
    p[0x16] &= 0x10

    def put(at, mask, value):
        p[at] = p[at] & ~mask & 0xFF | value & mask

    if "targetTemperature" in change:
        t = min(32, max(16, change["targetTemperature"]))
        put(0x0A, 0xF8, int(t) - 8 << 3)
        put(0x0C, 0x80, 0x80 if t % 1 >= 0.5 else 0)
    if "swingVert" in change:
        put(0x0A, 0x07, change["swingVert"])
    if "swingHor" in change:
        put(0x0B, 0xE0, change["swingHor"] << 5)
    if "fanSpeed" in change:
        p[0x0D] = FANS[change["fanSpeed"]] << 5
    if "mode" in change:
        put(0x0F, 0xE0, MODES[change["mode"]] << 5)
    for k, (at, n) in FLAGS.items():
        if k in change:
            put(at, 1 << n, 1 << n if change[k] else 0)
    return unit_frame(p)


def read_change(raw):
    """Keeps only known settings with values that make sense."""
    if raw is None:
        return None
    if not isinstance(raw, dict):
        raise KlimaError("Hibás kérés.")
    out = {k: raw[k] for k in FLAGS if isinstance(raw.get(k), bool)}
    for key, table in (("mode", MODES), ("fanSpeed", FANS)):
        if isinstance(raw.get(key), str) and raw[key] in table:
            out[key] = raw[key]
    t = raw.get("targetTemperature")
    if isinstance(t, (int, float)) and not isinstance(t, bool) and -100 < t < 100:
        out["targetTemperature"] = t
    for key, allowed in (("swingVert", (0, 1, 2, 3, 4, 5, 7)), ("swingHor", (0, 1))):
        if type(raw.get(key)) is int and raw[key] in allowed:
            out[key] = raw[key]
    if not out:
        raise KlimaError("Hibás kérés.")
    return out


# --- the newer module, TCP 12416 ----------------------------------------------


class Link:
    def __init__(self, host):
        self.sock = socket.create_connection((host, 12416), timeout=4)
        self.buffer, self.serial, self.closed = b"", 0, False

    def __enter__(self):
        return self

    def __exit__(self, *_):
        self.sock.close()

    def send(self, kind, payload=b""):
        self.serial = self.serial % 0xFFFF + 1
        self.sock.sendall(pack(kind, self.serial, payload))
        return self.serial

    def receive(self, deadline):
        left = deadline - time.monotonic()
        if left <= 0 or self.closed or not select.select([self.sock], [], [], left)[0]:
            return b""
        got = self.sock.recv(4096)
        self.closed = not got
        return got

    def next(self, deadline):
        while True:
            if len(self.buffer) >= 4:
                size = int.from_bytes(self.buffer[2:4], "little")
                if self.buffer[:2] != b"\xa5\xa5" or not 10 <= size <= 4096:
                    raise KlimaError("A klíma ismeretlen választ küldött.")
                if len(self.buffer) >= size:
                    message, self.buffer = unpack(self.buffer[:size]), self.buffer[size:]
                    if message:
                        return message
                    continue
            got = self.receive(deadline)
            if not got:
                return None
            self.buffer += got


class Session:
    """An open session; it is proven by reading the settings, as the module does not confirm one."""

    def __init__(self, unit, access):
        self.link, self.counted, self.counter = Link(unit["host"]), access["counted"], 0
        try:
            address = bytes.fromhex(unit["mac"])
            self.key = secrets.token_bytes(16)
            opener = md5(bytes.fromhex(access["secret"]) + (address[::-1] if access["reversed"] else address))
            self.link.send(SESSION, cbc_encrypt(opener, self.key) + md5(self.key))
            if not self.ask(read_frame(SETTINGS), lambda d: is_answer(d, SETTINGS)):
                raise KlimaError("A klíma nem válaszol.")
        except BaseException:
            self.close()
            raise

    def ask(self, frame, fits):
        if self.counted:
            frame, self.counter = le16(self.counter) + frame, self.counter + 1
        serial = self.link.send(MESSAGE, cbc_encrypt(self.key, frame))
        end, spare = time.monotonic() + WAIT, None
        while True:
            m = self.link.next(end)
            if not m:
                return spare
            kind, answered, payload = m
            if kind != REPLY + MESSAGE and not (self.counted and kind == MESSAGE):
                continue
            plain = cbc_decrypt(self.key, payload)
            if plain and self.counted and plain[2:3] == b"\xbb":
                plain = plain[2:]
            if not plain or not fits(plain):
                continue
            if answered == serial:
                return plain
            spare = spare or plain

    def close(self):
        self.link.sock.close()


def ask_passcode(host):
    """Some modules hand it out only once, so the caller keeps it at once."""

    def framed(m):
        p = m[2] if m and m[0] == REPLY + PASSCODE else b""
        return p[1 : 1 + p[0]] if p and p[0] and len(p) > p[0] else None

    with Link(host) as link:
        for kind in (PASSCODE, DETAILS):
            if link.closed:
                break
            link.send(kind)
            end = time.monotonic() + WAIT
            while m := link.next(end):
                if code := framed(m):
                    return code
    for _ in range(3):
        with Link(host) as link:
            link.sock.sendall(bytes.fromhex("0000000303000006"))
            data, end = b"", time.monotonic() + WAIT
            while got := link.receive(end):
                data += got
                if data[:1] == b"\xa5":
                    if code := framed(unpack(data)):
                        return code
                elif len(data) >= 10 and data[6:8] == b"\0\x07":
                    size = int.from_bytes(data[8:10], "big")
                    if size and len(data) >= 10 + size:
                        return data[10 : 10 + size]
    return None


def find_access(unit, passcode):
    ways = [(FIXED_SECRET, True)]
    if passcode:
        ways = [(passcode, False), (passcode[:10], False), (passcode[:10], True)] + ways
    for secret, counted in dict.fromkeys(ways):
        for reverse in (False, True):
            access = {"secret": secret.hex(), "counted": counted, "reversed": reverse}
            try:
                Session(unit, access).close()
                log("a klíma válaszol")
                return access
            except (KlimaError, OSError) as err:
                log(f"próba{', számlálóval' if counted else ''}{', fordított MAC' if reverse else ''}: {err}")
    return None


# --- the older module, UDP 80 -------------------------------------------------

LEGACY_KEY = bytes.fromhex("097628343fe99e23765c1513accf8b02")
LEGACY_IV = bytes.fromhex("562e17996d093d28ddb3ba695a2e6f58")
LEGACY_TYPES = {0x4E2A, 0x62C0, 0xAF7F, 0xAF82, 0x621F, 0x6228, 0x51C5, 0x6245, 0xAC56, 0x4EA4}


def legacy_sum(data):
    return le16(0xBEAF + sum(data))


def legacy_hello():
    now, p = time.localtime(), bytearray(0x30)
    p[0x08:0x0C] = int((now.tm_gmtoff or 0) / 3600).to_bytes(4, "little", signed=True)
    p[0x0C:0x0E] = le16(now.tm_year)
    p[0x0E:0x14] = bytes([now.tm_min, now.tm_hour, now.tm_year % 100, now.tm_wday, now.tm_mday, now.tm_mon])
    p[0x26] = 6
    p[0x20:0x22] = legacy_sum(p)
    return bytes(p)


class Legacy:
    def __init__(self, unit):
        self.unit, self.key, self.id = unit, LEGACY_KEY, bytes(4)
        self.count = secrets.randbelow(0xFFFF)
        p = bytearray(0x50)
        p[0x04:0x13] = b"1" * 15
        p[0x1E] = p[0x2D] = 1
        p[0x30:0x37] = b"Test  1"
        got = self.send(0x65, bytes(p))
        if not got or len(got) < 0x14:
            raise KlimaError("A klíma nem válaszol.")
        self.id, self.key = got[:4], got[4:0x14]

    def send(self, command, payload):
        self.count += 1
        p = bytearray(0x38)
        p[:8] = bytes.fromhex("5aa5aa555aa5aa55")
        p[0x24:0x26], p[0x26] = le16(self.unit.get("devtype") or 0x4E2A), command
        p[0x28:0x2A], p[0x2A:0x30] = le16(self.count), bytes.fromhex(self.unit["mac"])
        p[0x30:0x34], p[0x34:0x36] = self.id, legacy_sum(payload)
        p += cbc_encrypt(self.key, payload, LEGACY_IV, pad=False)
        p[0x20:0x22] = legacy_sum(p)
        replies = udp([self.unit["host"]], 80, bytes(p), 4, first=True)
        if not replies or len(replies[0][1]) < 0x38:
            return None
        got = replies[0][1]
        error = int.from_bytes(got[0x22:0x24], "little")
        if error == 0xFFFF:
            raise KlimaError("A klímát egy gyári app zárolta. Töröld onnan, és párosítsd újra.")
        if error:
            raise KlimaError(f"A klíma hibát jelzett: {error:x}")
        return cbc_decrypt(self.key, got[0x38:], LEGACY_IV, pad=False)

    def ask(self, frame, fits):
        got = self.send(0x6A, (le16(len(frame)) + frame).ljust(32, b"\0"))
        return got[2:] if got and fits(got[2:]) else None

    def close(self):
        pass


# --- finding the units --------------------------------------------------------


def udp(hosts, port, data, timeout, first=False):
    replies = []
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        s.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
        for host in hosts:
            try:
                s.sendto(data, (host, port))
            except OSError:
                pass  # iOS refuses some addresses; the others are still asked
        end = time.monotonic() + timeout
        while (left := end - time.monotonic()) > 0 and select.select([s], [], [], left)[0]:
            try:
                got, sender = s.recvfrom(4096)
            except OSError:
                continue
            replies.append((sender[0], got))
            if first:
                break
    return replies


def own_network():
    """The /24 of the phone. Nothing is sent: connecting UDP only picks the interface."""
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        try:
            s.connect(("192.0.2.1", 9))
            net = ipaddress.ip_network(s.getsockname()[0] + "/24", strict=False)
        except OSError:
            net = None
    if not net or not net.is_private or net.is_loopback:
        raise KlimaError("A telefon nincs wifin.")
    return net


def discover(net):
    found = {}
    for hosts in ([str(net.broadcast_address)], [str(h) for h in net.hosts()]):
        for host, data in udp(hosts, 12414, pack(HELLO, 1), 2):
            m = unpack(data)
            if m and m[0] == REPLY + HELLO and len(m[2]) >= 14 and m[2][7] == 6:
                mac = m[2][8:14].hex()
                found[mac] = {"mac": mac, "host": host, "kind": "aplus"}
        for host, d in udp(hosts, 80, legacy_hello(), 2):
            if len(d) < 0x40 or int.from_bytes(d[0x34:0x36], "little") not in LEGACY_TYPES:
                continue
            f = {"mac": d[0x3A:0x40][::-1].hex(), "host": host, "kind": "legacy"}
            f.update(devtype=int.from_bytes(d[0x34:0x36], "little"), locked=len(d) > 0x7F and d[0x7F] != 0)
            found.setdefault(f["mac"], f)
        if found:
            break
    log(f"keresés: {len(found)} klíma ({', '.join(f['host'] + ' ' + f['kind'] for f in found.values()) or '-'})")
    return list(found.values())


# --- the kept units -----------------------------------------------------------


def is_hex(v, size=None):
    return isinstance(v, str) and re.fullmatch(r"([0-9a-f]{2})+", v) is not None and size in (None, len(v))


def read_unit(u):
    if not isinstance(u, dict) or not is_hex(u.get("mac"), 12) or u.get("kind") not in ("aplus", "legacy"):
        return None
    if not isinstance(u.get("name"), str) or not u["name"].strip():
        return None
    unit = {"mac": u["mac"], "name": u["name"].strip()[:40], "host": None, "kind": u["kind"]}
    try:
        unit["host"] = str(ipaddress.IPv4Address(u.get("host")))
    except ValueError:
        pass
    if type(u.get("devtype")) is int:
        unit["devtype"] = u["devtype"]
    if is_hex(u.get("passcode")):
        unit["passcode"] = u["passcode"]
    a = u.get("access")
    if isinstance(a, dict) and is_hex(a.get("secret")):
        unit["access"] = {"secret": a["secret"], "counted": a.get("counted") is True, "reversed": a.get("reversed") is True}
    return unit


def from_share_code(text):
    code = re.search(r"(?i:AUX1):([A-Za-z0-9+/]+=*)", re.sub(r"\s+", "", text))
    try:
        units = json.loads(base64.b64decode(code[1])) if code else []
    except ValueError:
        units = []
    good = [u for u in map(read_unit, units if isinstance(units, list) else []) if u]
    if not good:
        raise KlimaError("Ez nem érvényes megosztási kód. Az egészet másold be.")
    return good


class Klima:
    def __init__(self, path=DATA):
        self.path, self.guard, self.locks, self.found = path, threading.RLock(), {}, []
        try:
            with open(path, encoding="utf-8") as f:
                self.data = json.load(f)
        except FileNotFoundError:
            self.data = {"key": secrets.token_urlsafe(18), "units": []}
            self.save()

    def save(self):
        with self.guard:
            tmp = self.path + ".tmp"
            with open(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w", encoding="utf-8") as f:
                json.dump(self.data, f, ensure_ascii=False, indent=1)
            os.replace(tmp, self.path)

    def find(self, mac):
        return next((u for u in self.data["units"] if u["mac"] == mac), None)

    def keep(self, unit):
        with self.guard:
            old = self.find(unit["mac"])
            if old:
                name = old["name"]
                old.clear()
                old.update(unit, name=name)
            else:
                self.data["units"].append(dict(unit))
            self.save()

    def free_name(self):
        taken, n = {u["name"] for u in self.data["units"]}, 2
        name = "Klíma"
        while name in taken:
            name, n = f"Klíma {n}", n + 1
        return name

    def connect(self, unit):
        """Learns how the unit can be controlled, and keeps it."""
        if unit["kind"] == "legacy":
            Legacy(unit)
            self.keep(unit)
            return unit
        code = bytes.fromhex(unit.get("passcode", ""))
        access = find_access(unit, code) if code else None
        if not access:
            new = ask_passcode(unit["host"])
            log("kód kérése a klímától: " + ("megkaptuk" if new else "nem adta ki"))
            if new:
                unit = {**unit, "passcode": new.hex()}
                self.keep(unit)
            if new or not code:
                access = find_access(unit, new)
        if not access:
            raise KlimaError("A klíma nem adja ki a kódját. Vedd át az Android appból a megosztási kóddal.")
        unit = {**unit, "access": access}
        self.keep(unit)
        return unit

    def exchange(self, unit, change):
        if not unit["host"]:
            raise KlimaError("A klíma még nem látszik a hálózaton.")
        if unit["kind"] == "aplus" and not unit.get("access"):
            unit = self.connect(unit)
        s = Legacy(unit) if unit["kind"] == "legacy" else Session(unit, unit["access"])

        def ask(frame, fits):
            for _ in range(3):
                if got := s.ask(frame, fits):
                    return got
                time.sleep(0.7)
            return None

        def settings():
            return ask(read_frame(SETTINGS), lambda d: is_answer(d, SETTINGS))

        try:
            data = settings()
            if not data:
                raise KlimaError("A klíma nem küldte el az állapotát.")
            if change:
                if not ask(write_frame(data, change), lambda d: len(d) > 2 and d[0] == 0xBB and d[2] == 7):
                    raise KlimaError("A klíma nem igazolta vissza a parancsot.")
                data = settings() or data
            return parse(data, ask(read_frame(SENSOR), lambda d: is_answer(d, SENSOR)))
        finally:
            s.close()

    def control(self, mac, change=None):
        # A unit serves one request at a time.
        with self.locks.setdefault(mac, threading.Lock()):
            unit = self.find(mac)
            if not unit:
                raise KlimaError("Ez a klíma már nincs a listában.")
            unit = dict(unit)
            try:
                return self.exchange(unit, change)
            except (KlimaError, OSError) as err:
                first = err
                log(f"újrapróbálom: {err}")
            # Only the home network is searched, never the one of a mobile provider.
            net = own_network()
            if unit["host"] and ipaddress.ip_address(unit["host"]) not in net:
                raise KlimaError("A telefon nem az otthoni wifin van.")
            hit = next((f for f in discover(net) if f["mac"] == mac), None)
            if not hit:
                raise KlimaError("A klíma nem látszik a hálózaton. Az a-Shell elérheti a helyi hálózatot?") from first
            unit["host"] = hit["host"]
            self.keep(unit)
            return self.exchange(unit, change)

    # What the page asks for; the same as the API of server/app.ts.
    def api(self, name, b):
        if name == "log":
            return "\n".join(LOG)
        if name == "copy":
            # The clipboard of the page does not work in a-Shell's web view.
            if not in_ashell() or subprocess.run(["pbcopy"], input="\n".join(LOG).encode(), check=False).returncode:
                raise KlimaError("Nem sikerült a vágólapra másolni.")
            return None
        if name == "units":
            return [{k: u[k] for k in ("mac", "name", "host", "kind")} for u in self.data["units"]]
        if name == "control":
            return self.control(b.get("mac"), read_change(b.get("change")))
        if name == "discover":
            self.found = discover(own_network())
            return self.found
        if name == "add":
            f = next((f for f in self.found if f["mac"] == b.get("mac")), None)
            if not f:
                raise KlimaError("Előbb keresd meg a klímát a hálózaton.")
            if f.get("locked"):
                raise KlimaError("A klímát egy gyári app zárolta. Töröld onnan, és párosítsd újra.")
            rest = {k: v for k, v in f.items() if k != "locked"}
            with self.locks.setdefault(f["mac"], threading.Lock()):
                self.connect({"name": self.free_name(), **(self.find(f["mac"]) or {}), **rest})
            return None
        if name == "import":
            for u in from_share_code(str(b.get("code"))):
                old = self.find(u["mac"])
                # The shared name comes along, unless nobody has given it one.
                if old and not re.fullmatch(r"Klíma( \d+)?", u["name"]):
                    old["name"] = u["name"]
                self.keep(u)
            return None
        if name == "rename":
            unit, new = self.find(b.get("mac")), str(b.get("name") or "").strip()[:40]
            if not unit or not new:
                raise KlimaError("Hibás kérés.")
            unit["name"] = new
            self.save()
            return None
        if name == "remove":
            with self.guard:
                self.data["units"] = [u for u in self.data["units"] if u["mac"] != b.get("mac")]
                self.save()
            return None
        raise KlimaError("Nincs ilyen művelet.")


# --- the page -----------------------------------------------------------------


def version():
    with open(__file__, "rb") as f:
        return hashlib.sha256(f.read()).hexdigest()[:16]


def make_handler(klima, stop):
    key, build = klima.data["key"], version()

    class Handler(http.server.BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"
        timeout = 30

        def log_message(self, *_):
            pass

        def reply(self, status, body=b"", kind="application/json", **headers):
            if not isinstance(body, bytes):
                body = json.dumps(body).encode()
            self.send_response(status)
            self.send_header("Content-Type", kind)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-cache")
            for k, v in headers.items():
                self.send_header(k.replace("_", "-"), v)
            self.end_headers()
            self.wfile.write(body)

        def own_host(self):
            # Another name for this address would be a web page trying to reach the units.
            return (self.headers.get("Host") or "").split(":")[0] == "127.0.0.1"

        def do_GET(self):
            path = self.path.split("?")[0]
            if not self.own_host():
                return self.reply(403)
            if path == "/health":
                return self.reply(200, {"klima": build})
            if path.startswith("/k/"):
                if not hmac.compare_digest(path[3:].encode(), key.encode()):
                    return self.reply(404)
                cookie = f"klima={key}; HttpOnly; SameSite=Strict; Path=/; Max-Age=34560000"
                return self.reply(302, Location="/", Set_Cookie=cookie)
            asset = UI.get("/index.html" if path == "/" else path)
            if not asset:
                return self.reply(404)
            ext = path.rsplit(".", 1)[-1]
            kind = {"js": "text/javascript", "css": "text/css"}.get(ext, "text/html; charset=utf-8")
            return self.reply(200, zlib.decompress(base64.b64decode(asset)), kind)

        def do_POST(self):
            size = int(self.headers.get("Content-Length") or 0)
            body = self.rfile.read(size) if size <= 100_000 else b""
            if not self.own_host() or not (self.headers.get("Content-Type") or "").startswith("application/json"):
                return self.reply(400, {"error": "Hibás kérés."})
            sent = re.search(r"(?:^|;\s*)klima=([\w-]+)", self.headers.get("Cookie") or "")
            if not sent or not hmac.compare_digest(sent[1].encode(), key.encode()):
                return self.reply(401, {"error": "Írd be újra az a-Shellben: klima"})
            if self.path == "/api/quit":
                self.reply(200, {"result": None})
                threading.Thread(target=stop, daemon=True).start()
                return None
            try:
                b = json.loads(body)
                result = klima.api(self.path.removeprefix("/api/"), b if isinstance(b, dict) else {})
                return self.reply(200, {"result": result})
            except KlimaError as err:
                log(f"hiba: {err}")
                return self.reply(422, {"error": str(err)})
            except (OSError, ValueError) as err:
                log(f"hiba: {err}")
                return self.reply(422, {"error": f"A klíma nem érhető el ({err})."})

    return Handler


class Server(http.server.ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True

    def handle_error(self, *_):
        pass  # the web view drops requests it no longer needs


def ask_page(port, key, path="/health"):
    """The answer of a page that already runs on this port, or None."""
    request = urllib.request.Request(f"http://127.0.0.1:{port}{path}")
    if path != "/health":
        request.data = b"{}"
        request.headers = {"Content-type": "application/json", "Cookie": f"klima={key}"}
    try:
        with urllib.request.urlopen(request, timeout=2) as r:
            return json.load(r)
    except (OSError, ValueError):
        return None


class Page:
    """Serves the page, and listens again when iOS took the socket of the suspended app."""

    def __init__(self, klima, port=8731):
        self.klima, self.port, self.server = klima, port, None
        self.guard, self.stopped = threading.Lock(), threading.Event()
        self.handler = make_handler(klima, self.stop)

    def alive(self):
        return ask_page(self.port, self.klima.data["key"]) is not None

    def listen(self):
        self.server = Server(("127.0.0.1", self.port), self.handler)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def start(self):
        """Takes the first free port: a-Shell itself may still hold the one of a run that was cut off."""
        for port in [*range(self.port, self.port + 20), 0]:
            self.port = port
            try:
                self.listen()
                break
            except OSError as err:
                if port == 0:
                    raise
                log(f"a {port} port foglalt: {err}")
        self.port = self.server.server_address[1]
        self.klima.data["port"] = self.port
        self.klima.save()
        threading.Thread(target=self.watch, daemon=True).start()

    def watch(self):
        misses = 0
        while not self.stopped.wait(1.5):
            misses = 0 if self.alive() else misses + 1
            if misses >= 2:
                with self.guard:
                    if self.stopped.is_set():
                        return
                    try:
                        self.server.socket.close()
                        self.listen()
                        misses = 0
                        log("az oldal újraindult")
                    except OSError as err:
                        log(f"az oldal nem indult újra: {err}")

    def stop(self):
        """Gives the port back. In a-Shell nothing else does: a command is not a process there."""
        self.stopped.set()
        with self.guard:
            if self.server:
                server, self.server = self.server, None
                # shutdown() would wait forever for a loop that iOS already ended.
                threading.Thread(target=server.shutdown, daemon=True).start()
                time.sleep(0.6)
                server.server_close()


def in_ashell():
    return os.environ.get("TERM_PROGRAM") == "a-Shell"


def show(url):
    if in_ashell():
        subprocess.run(["internalbrowser", url], check=False)
    else:
        print(url, flush=True)


def install():
    """Puts the script where a-Shell looks for commands, so that `klima` starts it."""
    here, target = os.path.realpath(__file__), os.path.join(DOCS, "bin", "klima")
    if not in_ashell() or here == os.path.realpath(target):
        return
    os.makedirs(os.path.dirname(target), exist_ok=True)
    shutil.copyfile(here, target)
    os.chmod(target, 0o700)
    print("Telepítve. Legközelebb elég ennyi: klima")


def open_page(klima):
    key, port = klima.data["key"], klima.data.get("port", 8731)
    running = ask_page(port, key)
    if running and running.get("klima") == version():
        return show(f"http://127.0.0.1:{port}/k/{key}")
    if running:
        # An older version still runs: it makes room for this one.
        ask_page(port, key, "/api/quit")
        time.sleep(1.2)
    page = Page(klima)
    try:
        page.start()
        url = f"http://127.0.0.1:{page.port}/k/{key}"
        show(url)
        print("Fut a klíma felülete. Újra megnyitás: Enter. Kilépés: q és Enter.", flush=True)
        for line in sys.stdin:
            if page.stopped.is_set() or line.strip().lower() in ("q", "quit", "exit"):
                break
            show(url)
        else:
            # With nothing to read the page still needs its server.
            while in_ashell() and not page.stopped.wait(60):
                pass
    except KeyboardInterrupt:
        pass
    finally:
        page.stop()
    print("Kilépett. Újraindítás: klima", flush=True)


def main():
    install()
    open_page(Klima())


if __name__ == "__main__":
    main()
