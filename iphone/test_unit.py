"""The Python side against simulated units; the twin of src/__tests__/control.test.ts."""

import ipaddress
import os
import socket
import sys
import tempfile
import threading
import unittest
from unittest import mock

sys.path.insert(0, os.path.dirname(__file__))
import klima as k
from test_klima import SENSOR, SETTINGS

MAC = "aabbccddeeff"
CODE = b"0123456789AB"
HOME = ipaddress.ip_network("192.168.1.0/24")


def answer(unit, frame):
    if frame[6] == 2:
        return unit.settings if frame[8] == k.SETTINGS else SENSOR
    unit.settings = unit.settings[:10] + frame[10:23] + unit.settings[23:]
    return k.unit_frame(bytes([0xBB, 0, 7, 0, 0, 0, 4, 0, 1, 1, 0, 0]))


class Unit:
    """A newer module: the protocol as the unit speaks it, on a real socket."""

    def __init__(self, secret=CODE, counted=False, reverse=False, gives="framed", host="192.168.1.50"):
        self.secret, self.counted, self.gives, self.host = secret, counted, gives, host
        self.address = bytes.fromhex(MAC)[::-1] if reverse else bytes.fromhex(MAC)
        self.settings = SETTINGS

    def connect(self, address, timeout=None):
        if address != (self.host, 12416):
            raise OSError("unreachable")
        near, far = socket.socketpair()
        threading.Thread(target=self.serve, args=(far,), daemon=True).start()
        return near

    @staticmethod
    def messages(sock):
        """Cuts the stream into messages: two sent one after the other may arrive together."""
        buffer = b""
        while got := sock.recv(4096):
            buffer += got
            while len(buffer) >= 8:
                size = int.from_bytes(buffer[2:4], "little") if buffer[:2] == b"\xa5\xa5" else 8
                if len(buffer) < size:
                    break
                yield buffer[:size]
                buffer = buffer[size:]

    def serve(self, sock):
        key, expected = None, 0
        with sock:
            for data in self.messages(sock):
                if data == bytes.fromhex("0000000303000006"):
                    if self.gives == "plain":
                        sock.sendall(bytes(7) + b"\x07" + len(CODE).to_bytes(2, "big") + CODE)
                    continue
                kind, serial, payload = k.unpack(data)
                if kind == k.PASSCODE and self.gives == "framed":
                    sock.sendall(k.pack(k.REPLY + kind, serial, bytes([len(CODE)]) + CODE))
                elif kind == k.SESSION:
                    got = k.cbc_decrypt(k.md5(self.secret + self.address), payload[:32])
                    key = got if got and k.md5(got) == payload[32:] else None
                elif kind == k.MESSAGE and key:
                    frame = k.cbc_decrypt(key, payload)
                    if self.counted:
                        if frame[:2] != k.le16(expected):
                            continue
                        frame, expected = frame[2:], expected + 1
                    body = (b"\t\t" if self.counted else b"") + answer(self, frame)
                    message = k.pack(k.REPLY + kind, serial, k.cbc_encrypt(key, body))
                    # TCP keeps no message borders.
                    sock.sendall(message[:3])
                    sock.sendall(message[3:])

    def udp(self, hosts, port, data, timeout, first=False):
        if self.host not in hosts or port != 12414:
            return []
        return [(self.host, b"noise"), (self.host, k.pack(k.REPLY + k.HELLO, 1, bytes(7) + b"\x06" + bytes.fromhex(MAC)))]


class OldUnit:
    """An older module, UDP 80."""

    host, key, error, locked = "192.168.1.50", bytes(range(16)), 0, 0

    def __init__(self):
        self.settings = SETTINGS

    def connect(self, address, timeout=None):
        raise OSError("unreachable")

    def udp(self, hosts, port, data, timeout, first=False):
        if self.host not in hosts or port != 80:
            return []
        if data[0x26] == 6:
            p = bytearray(0x80)
            p[0x34:0x36], p[0x3A:0x40], p[0x7F] = k.le16(0x4E2A), bytes.fromhex(MAC)[::-1], self.locked
            return [(self.host, bytes(p))]
        first_time = data[0x26] == 0x65
        plain = k.cbc_decrypt(k.LEGACY_KEY if first_time else self.key, data[0x38:], k.LEGACY_IV, pad=False)
        if first_time:
            body = b"\1\2\3\4" + self.key + bytes(12)
        else:
            got = answer(self, plain[2 : 2 + plain[0]])
            body = k.le16(len(got)) + got
            body += bytes(-len(body) % 16)
        head = bytearray(0x38)
        head[0x22:0x24] = k.le16(self.error)
        return [(self.host, bytes(head) + k.cbc_encrypt(k.LEGACY_KEY if first_time else self.key, body, k.LEGACY_IV, pad=False))]


class Control(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.klima = k.Klima(os.path.join(folder.name, "k.json"))
        for target, value in ((k, {"WAIT": 0.05}), (k.time, {"sleep": lambda _: None})):
            for name, v in value.items():
                patch = mock.patch.object(target, name, v)
                patch.start()
                self.addCleanup(patch.stop)

    def use(self, unit, net=HOME):
        own = mock.Mock(return_value=net) if net else mock.Mock(side_effect=k.KlimaError("noWifi"))
        for target, name, v in ((k.socket, "create_connection", unit.connect), (k, "udp", unit.udp), (k, "own_network", own)):
            patch = mock.patch.object(target, name, v)
            patch.start()
            self.addCleanup(patch.stop)
        return unit

    def known(self, **more):
        access = {"secret": CODE.hex(), "counted": False, "reversed": False}
        unit = {"mac": MAC, "name": "Kitchen", "host": "192.168.1.50", "kind": "aplus", "passcode": CODE.hex()}
        self.klima.keep({**unit, "access": access, **more})

    def test_finds_adds_and_controls_a_unit(self):
        self.use(Unit())
        with self.assertRaisesRegex(k.KlimaError, "searchFirst"):
            self.klima.api("add", {"mac": MAC})
        self.assertEqual(self.klima.api("discover", {}), [{"mac": MAC, "host": "192.168.1.50", "kind": "aplus"}])
        self.klima.api("add", {"mac": MAC})
        self.assertEqual(self.klima.api("units", {})[0]["name"], "AC")
        self.assertEqual(self.klima.find(MAC)["passcode"], CODE.hex())
        state = self.klima.api("control", {"mac": MAC})
        self.assertEqual((state["mode"], state["targetTemperature"], state["currentTemperature"]), ("cool", 24, 25))
        state = self.klima.api("control", {"mac": MAC, "change": {"mode": "heat", "targetTemperature": 21.5}})
        self.assertEqual((state["mode"], state["targetTemperature"], state["quiet"]), ("heat", 21.5, True))
        self.assertNotIn(CODE.hex(), self.klima.api("log", {}))
        self.klima.api("remove", {"mac": MAC})
        self.assertEqual(self.klima.api("units", {}), [])
        for sent, given in (("Klíma", "Klíma"), ("<b>", "AC"), (["AC"], "AC")):
            self.klima.api("add", {"mac": MAC, "name": sent})
            self.assertEqual(self.klima.api("units", {})[0]["name"], given)
            self.klima.api("remove", {"mac": MAC})
        self.assertRaises(k.KlimaError, self.klima.api, "nothing", {})

    def test_every_way_in(self):
        cut = CODE[:10]
        for options, want in (
            ({"reverse": True}, (CODE, False, True)),
            ({"secret": cut}, (cut, False, False)),
            ({"secret": cut, "counted": True}, (cut, True, False)),
            ({"secret": k.FIXED_SECRET, "counted": True, "gives": "never"}, (k.FIXED_SECRET, True, False)),
            ({"gives": "plain"}, (CODE, False, False)),
        ):
            with self.subTest(options):
                self.use(Unit(**options))
                unit = {"mac": MAC, "name": "x", "host": "192.168.1.50", "kind": "aplus"}
                access = self.klima.connect(unit)["access"]
                self.assertEqual((bytes.fromhex(access["secret"]), access["counted"], access["reversed"]), want)
                self.assertEqual(self.klima.control(MAC)["targetTemperature"], 24)

    def test_says_so_when_the_unit_lets_nobody_in(self):
        self.use(Unit(gives="never"))
        with self.assertRaisesRegex(k.KlimaError, "notAllowed"):
            self.klima.connect({"mac": MAC, "name": "x", "host": "192.168.1.50", "kind": "aplus"})

    def test_asks_again_when_a_datagram_got_lost(self):
        for lost, count in ((1, 1), (2, 0)):
            unit, left = Unit(), [lost]
            answers = unit.udp

            def udp(hosts, port, *more, left=left, answers=answers):
                got = answers(hosts, port, *more)
                if got and left[0]:
                    left[0] -= 1
                    return []
                return got

            unit.udp = udp
            self.use(unit)
            self.assertEqual(len(self.klima.api("discover", {})), count)

    def test_follows_a_unit_to_its_new_address(self):
        self.known(host="192.168.1.9")
        self.use(Unit(host="192.168.1.77"))
        self.assertFalse(self.klima.control(MAC, {"power": False})["power"])
        self.assertEqual((self.klima.find(MAC)["host"], self.klima.find(MAC)["name"]), ("192.168.1.77", "Kitchen"))

    def test_tells_what_is_missing(self):
        with self.assertRaisesRegex(k.KlimaError, "gone"):
            self.klima.control(MAC)
        self.known()
        for net, why in (
            (HOME, "notFound"),
            (ipaddress.ip_network("10.0.0.0/24"), "notHome"),
            (None, "noWifi"),
        ):
            self.use(Unit(host="192.168.2.1"), net)
            with self.assertRaisesRegex(k.KlimaError, why):
                self.klima.control(MAC)

    def test_an_older_unit(self):
        unit = self.use(OldUnit())
        self.klima.api("discover", {})
        self.klima.api("add", {"mac": MAC})
        self.assertEqual(self.klima.find(MAC)["devtype"], 0x4E2A)
        self.assertEqual(self.klima.control(MAC, {"fanSpeed": "high"})["fanSpeed"], "high")
        for error, why in ((0xFFFF, "locked"), (0xFFF9, "fff9")):
            unit.error = error
            with self.assertRaisesRegex(k.KlimaError, why):
                self.klima.control(MAC)
        unit.locked = 1
        self.klima.api("discover", {})
        with self.assertRaisesRegex(k.KlimaError, "locked"):
            self.klima.api("add", {"mac": MAC})


class Network(unittest.TestCase):
    def test_datagrams_come_back(self):
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as echo:
            echo.bind(("127.0.0.1", 0))

            def serve():
                for _ in range(2):
                    data, sender = echo.recvfrom(100)
                    echo.sendto(data, sender)

            threading.Thread(target=serve, daemon=True).start()
            port = echo.getsockname()[1]
            self.assertEqual(k.udp(["127.0.0.1"], port, b"hi", 0.2), [("127.0.0.1", b"hi")])
            self.assertEqual(k.udp(["127.0.0.1"], port, b"hi", 2, first=True), [("127.0.0.1", b"hi")])

    def test_only_a_home_network_is_searched(self):
        for own, want in (("192.168.1.20", "192.168.1.0/24"), ("8.8.8.8", None), ("127.0.0.1", None)):
            with mock.patch.object(k.socket, "socket") as sock:
                sock.return_value.__enter__.return_value.getsockname.return_value = (own, 9)
                if want:
                    self.assertEqual(str(k.own_network()), want)
                else:
                    self.assertRaises(k.KlimaError, k.own_network)


if __name__ == "__main__":
    unittest.main()
