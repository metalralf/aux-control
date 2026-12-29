import json
import os
import socket
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request

sys.path.insert(0, os.path.dirname(__file__))
import klima as k

# From src/__tests__/protocol.test.ts, so that both ports agree.
SETTINGS = bytes.fromhex("bb00070000000f00011181200062802000002000100000fc4a")
SENSOR = bytes.fromhex("bb000700000018000121e02100013c393131316435353839" + "00" * 30)
UNIT = {"mac": "aabbccddeeff", "name": "Nappali", "host": "127.0.0.1", "kind": "aplus", "passcode": "3031"}


def share(units):
    return "AUX1:" + k.base64.b64encode(json.dumps(units).encode()).decode()


class Protocol(unittest.TestCase):
    def test_aes_matches_the_published_vectors(self):
        key = bytes.fromhex("2b7e151628aed2a6abf7158809cf4f3c")
        iv = bytes(range(16))
        text = bytes.fromhex("6bc1bee22e409f96e93d7e117393172aae2d8a571e03ac9c9eb76fac45af8e51")
        code = bytes.fromhex("7649abac8119b246cee98e9b12e9197d5086cb9b507219ee95db113a917678b2")
        self.assertEqual(k.cbc_encrypt(key, text, iv, pad=False), code)
        self.assertEqual(k.cbc_decrypt(key, code, iv, pad=False), text)
        for n in range(33):
            self.assertEqual(k.cbc_decrypt(key, k.cbc_encrypt(key, b"x" * n)), b"x" * n)

    def test_messages(self):
        self.assertEqual(k.crc16(b"123456789"), 0x29B1)
        self.assertEqual(k.read_frame(k.SETTINGS).hex(), "bb0006800000020011012b7e")
        self.assertEqual(k.unpack(k.pack(7, 300, b"abc")), (7, 300, b"abc"))
        self.assertIsNone(k.unpack(k.pack(7, 300, b"abc")[:-1] + b"\0"))

    def test_state(self):
        s = k.parse(SETTINGS, SENSOR)
        want = dict(power=True, mode="cool", targetTemperature=24, fanSpeed="low", quiet=True, light=True)
        self.assertEqual({n: s[n] for n in want}, want)
        self.assertEqual((s["currentTemperature"], s["swingVert"], s["swingHor"]), (25, 1, 1))

    def test_a_write_changes_only_what_was_asked_for(self):
        after = k.parse(k.write_frame(SETTINGS, {"mode": "heat", "targetTemperature": 21.5}))
        self.assertEqual(after, {**k.parse(SETTINGS), "mode": "heat", "targetTemperature": 21.5})

    def test_change_is_checked(self):
        self.assertEqual(k.read_change({"power": True, "swingVert": 6, "x": 1}), {"power": True})
        for bad in ({}, {"mode": "x"}, {"power": 1}, [], {"swingHor": True}):
            self.assertRaises(k.KlimaError, k.read_change, bad)


class App(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        self.klima = k.Klima(os.path.join(self.dir.name, "k.json"))

    def test_share_code_and_names(self):
        k.command(self.klima, ["kod", share([UNIT])])
        self.klima.api("rename", {"mac": UNIT["mac"], "name": "Háló"})
        self.klima.api("import", {"code": "Szia\n" + share([UNIT])})
        self.assertEqual(self.klima.api("units", {}), [{"mac": UNIT["mac"], "name": "Háló", "host": "127.0.0.1", "kind": "aplus"}])
        self.assertEqual(k.Klima(self.klima.path).find(UNIT["mac"])["passcode"], "3031")
        for bad in ("", "AUX1:", "AUX1:e30=", share([{"mac": "x"}])):
            self.assertRaises(k.KlimaError, k.from_share_code, bad)

    def test_commands(self):
        self.klima.keep(UNIT)
        seen = []
        state = k.parse(SETTINGS, SENSOR)
        self.klima.control = lambda mac, change: seen.append(change(state) if callable(change) else change) or state
        for args in (["be"], ["ki", "nappali"], ["HŰTÉS", "23,5"], ["fok", "20", "Nappali"], ["valt"], ["állapot"]):
            self.assertEqual(k.command(self.klima, args), "Nappali: hűtés 24°, szoba 25°")
        self.assertEqual(
            seen,
            [
                {"power": True},
                {"power": False},
                {"power": True, "mode": "cool", "targetTemperature": 23.5},
                {"targetTemperature": 20},
                {"power": False},
                None,
            ],
        )
        for bad in (["fok"], ["hutes", "99"], ["be", "konyha"], ["mi"]):
            self.assertRaises(k.KlimaError, k.command, self.klima, bad)

    def test_page_needs_the_key_and_comes_back(self):
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            port = s.getsockname()[1]
        page = k.Page(self.klima, port)
        page.listen()
        base = f"http://127.0.0.1:{port}"

        def post(cookie="", host=None):
            headers = {"Content-Type": "application/json", "Cookie": cookie, **({"Host": host} if host else {})}
            try:
                with urllib.request.urlopen(urllib.request.Request(base + "/api/units", b"{}", headers)) as r:
                    return r.status, json.load(r)
            except urllib.error.HTTPError as err:
                with err:
                    return err.code, None

        good = "klima=" + self.klima.data["key"]
        self.assertEqual(post()[0], 401)
        self.assertEqual(post(good, "evil.example")[0], 400)
        self.assertEqual(post(good), (200, {"result": []}))
        threading.Thread(target=page.watch, daemon=True).start()
        page.server.shutdown()
        page.server.server_close()
        self.assertFalse(page.alive())
        for _ in range(20):
            k.time.sleep(0.5)
            if page.alive():
                break
        self.assertEqual(post(good), (200, {"result": []}))


if __name__ == "__main__":
    unittest.main()
