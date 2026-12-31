import json
import os
import socket
import sys
import tempfile
import unittest
import urllib.error
import urllib.request

sys.path.insert(0, os.path.dirname(__file__))
import klima as k

# From src/__tests__/protocol.test.ts, so that both ports agree.
SETTINGS = bytes.fromhex("bb00070000000f00011181200062802000002000100000fc4a")
SENSOR = bytes.fromhex("bb000700000018000121e02100013c393131316435353839" + "00" * 30)
UNIT = {"mac": "aabbccddeeff", "name": "Living room", "host": "192.168.1.50", "kind": "aplus", "passcode": "3031"}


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

    def test_the_power_limit_and_the_new_functions(self):
        for change in ({"powerLimit": 55}, {"powerLimit": 100}, {"soft": True, "childLock": True, "auxHeat": True}):
            after = k.write_frame(SETTINGS, change)
            self.assertEqual(k.parse(after), {**k.parse(SETTINGS), **change})
            off = {**dict.fromkeys(change, False), **({"powerLimit": 0} if "powerLimit" in change else {})}
            self.assertEqual(k.parse(k.write_frame(after, off)), k.parse(SETTINGS))
        self.assertEqual(k.read_change({"powerLimit": 30}), {"powerLimit": 30})
        for bad in (29, 101, 50.5, True, "50"):
            self.assertRaises(k.KlimaError, k.read_change, {"powerLimit": bad})

    def test_the_ionizer_is_not_taken_for_the_soft_airflow(self):
        running = k.write_frame(SETTINGS, {"health": True, "soft": True})
        self.assertEqual((k.parse(running)["health"], k.parse(running)["soft"]), (True, False))
        self.assertEqual(k.write_frame(running, {"targetTemperature": 20})[0x12] & 3, 3)
        self.assertEqual(k.write_frame(running, {"health": False})[0x12] & 3, 0)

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
        self.klima.api("import", {"code": share([UNIT])})
        self.klima.api("rename", {"mac": UNIT["mac"], "name": "Bedroom"})
        self.klima.api("import", {"code": "Hi\n" + share([{**UNIT, "name": "Klíma 2"}])})
        self.assertEqual(
            self.klima.api("units", {}), [{"mac": UNIT["mac"], "name": "Bedroom", "host": "192.168.1.50", "kind": "aplus"}]
        )
        self.klima.api("import", {"code": share([{**UNIT, "name": "Kitchen"}])})
        kept = k.Klima(self.klima.path).find(UNIT["mac"])
        self.assertEqual((kept["name"], kept["passcode"]), ("Kitchen", "3031"))
        self.assertEqual(k.from_share_code(share([UNIT]).replace("AUX1", "aux1"))[0]["mac"], UNIT["mac"])
        for bad in ("", "AUX1:", "AUX1:e30=", share([{"mac": "x"}])):
            self.assertRaises(k.KlimaError, k.from_share_code, bad)

    def test_keeps_what_is_known_of_the_functions(self):
        self.klima.api("import", {"code": share([{**UNIT, "has": {"eco": False, "evil": True, "sleep": 1}}])})
        self.klima.api("functions", {"mac": UNIT["mac"], "has": {"auxHeat": True, "x": True}})
        self.klima.api("import", {"code": share([{**UNIT, "has": {"soft": True}}])})
        self.klima.api("import", {"code": share([UNIT])})
        has = self.klima.api("units", {})[0]["has"]
        self.assertEqual(has, {"eco": False, "auxHeat": True, "soft": True})
        for bad in ({"mac": "x", "has": {"eco": True}}, {"mac": UNIT["mac"], "has": {}}, {"mac": UNIT["mac"]}):
            self.assertRaises(k.KlimaError, self.klima.api, "functions", bad)

    def test_keeps_the_typed_model(self):
        self.klima.api("import", {"code": share([{**UNIT, "model": " AUX  J\n09 "}])})
        self.klima.api("import", {"code": share([UNIT])})
        listed = self.klima.api("units", {})[0]
        self.assertEqual(listed["model"], "AUX J 09")
        self.assertEqual(set(listed), {"mac", "name", "host", "kind", "model"})
        self.klima.api("model", {"mac": UNIT["mac"], "model": "x" * 99})
        self.assertEqual(self.klima.api("units", {})[0]["model"], "x" * 60)
        self.klima.api("model", {"mac": UNIT["mac"], "model": " "})
        self.assertNotIn("model", self.klima.api("units", {})[0])
        self.assertRaises(k.KlimaError, self.klima.api, "model", {"mac": "x", "model": "y"})

    def test_a_code_points_only_to_a_home_network(self):
        for host in ("10.0.0.7", "172.16.0.1", "172.31.255.1", "192.168.1.50", "169.254.3.4"):
            self.assertEqual(k.from_share_code(share([{**UNIT, "host": host}]))[0]["host"], host)
        for host in ("8.8.8.8", "127.0.0.1", "172.32.0.1", "192.169.0.1", "10.0.0.256", "example.com", "::1", 7, None):
            self.assertIsNone(k.from_share_code(share([{**UNIT, "host": host}]))[0]["host"])
        kept = k.from_share_code(share([{**UNIT, "passcode": "ab" * 65}]))[0]
        self.assertNotIn("passcode", kept)

    def test_answers_are_guarded(self):
        page = k.Page(self.klima, free_port())
        page.start()
        self.addCleanup(page.stop)
        with urllib.request.urlopen(f"http://127.0.0.1:{page.port}/health") as r:
            self.assertIn("frame-ancestors 'none'", r.headers["Content-Security-Policy"])
            self.assertEqual(r.headers["X-Content-Type-Options"], "nosniff")
        for length, status in ((b"999999", b"413"), (b"-5", b"401"), (b"x", b"401"), (b"99999999999", b"401")):
            with socket.create_connection(("127.0.0.1", page.port), timeout=5) as s:
                s.sendall(
                    b"POST /api/units HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n"
                    b"Content-Type: application/json\r\nContent-Length: " + length + b"\r\n\r\n"
                )
                self.assertEqual(s.recv(4096).split()[1], status)

    def test_page_needs_the_key_and_comes_back(self):
        page = k.Page(self.klima, free_port())
        page.start()
        self.addCleanup(page.stop)

        def post(cookie="", host=None):
            headers = {"Content-Type": "application/json", "Cookie": cookie, **({"Host": host} if host else {})}
            url = f"http://127.0.0.1:{page.port}/api/units"
            try:
                with urllib.request.urlopen(urllib.request.Request(url, b"{}", headers)) as r:
                    return r.status, json.load(r)
            except urllib.error.HTTPError as err:
                with err:
                    return err.code, None

        good = "klima=" + self.klima.data["key"]
        self.assertEqual(post()[0], 401)
        self.assertEqual(post(good, "evil.example")[0], 400)
        self.assertEqual(post(good), (200, {"result": []}))
        page.server.shutdown()
        page.server.server_close()
        self.assertFalse(page.alive())
        for _ in range(20):
            k.time.sleep(0.5)
            if page.alive():
                break
        self.assertEqual(post(good), (200, {"result": []}))

    def test_quitting_gives_the_port_back(self):
        port = free_port()
        for _ in range(3):  # in one process, as in a-Shell
            page = k.Page(self.klima, port)
            page.start()
            self.assertEqual(page.port, port)
            self.assertTrue(page.alive())
            page.stop()
            self.assertFalse(page.alive())

    def test_a_port_left_taken_is_stepped_over(self):
        with socket.socket() as left:
            left.bind(("127.0.0.1", 0))
            left.listen()
            page = k.Page(self.klima, left.getsockname()[1])
            page.start()
            self.addCleanup(page.stop)
            self.assertNotEqual(page.port, left.getsockname()[1])
            self.assertTrue(page.alive())
            self.assertEqual(k.Klima(self.klima.path).data["port"], page.port)

    def test_a_running_page_leaves_when_asked_with_the_key(self):
        page = k.Page(self.klima, free_port())
        page.start()
        self.assertIsNone(k.ask_page(page.port, "wrong", "/api/quit"))
        self.assertTrue(page.alive())
        k.ask_page(page.port, self.klima.data["key"], "/api/quit")
        self.assertTrue(page.stopped.wait(3))
        k.time.sleep(1)
        self.assertFalse(page.alive())


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


if __name__ == "__main__":
    unittest.main()
