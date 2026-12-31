#!/bin/bash
# The finished APK on an Android emulator: it finds, adds and controls the simulated unit of this
# machine through its own native sockets. From inside, this machine is 10.0.2.2.
#   bash e2e/android.sh app.apk
set -euo pipefail
apk=$1
image="system-images;android-35;google_apis;x86_64"
tools="$ANDROID_HOME/cmdline-tools/latest/bin"
export PATH="$ANDROID_HOME/platform-tools:$PATH"
app=hu.metalralf.auxcontrol
mkdir -p android-screens

if [ -e /dev/kvm ]; then sudo chmod 666 /dev/kvm; fi
export ANDROID_AVD_HOME="$HOME/.android/avd"
mkdir -p "$ANDROID_AVD_HOME"
(yes 2>/dev/null || true) | "$tools/sdkmanager" --install "$image" emulator platform-tools | grep -v "%" || true
echo no | "$tools/avdmanager" create avd --force --name test --package "$image" --device pixel_6
"$ANDROID_HOME/emulator/emulator" -avd test -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect > emulator.log 2>&1 &
bun e2e/unit.ts &
finish() {
  code=$?
  # shellcheck disable=SC2046
  kill $(jobs -p) 2>/dev/null || true
  exit "$code"
}
trap finish EXIT

timeout 300 adb wait-for-device
timeout 300 adb shell 'while [ "$(getprop sys.boot_completed)" != 1 ]; do sleep 2; done'
# A slow emulator would cover the app with "Pixel Launcher is not responding".
adb shell settings put global hide_error_dialogs 1
adb shell settings put global window_animation_scale 0
adb shell settings put global transition_animation_scale 0
adb shell input keyevent 82

screen() {
  adb exec-out uiautomator dump /dev/tty 2>/dev/null || true
}
# The middle of the element whose text or description matches.
spot() {
  screen | python3 -c '
import re, sys
for node in re.findall(r"<node [^>]*>", sys.stdin.read()):
    said = re.findall(r"(?:text|content-desc)=\"([^\"]*)\"", node)
    if any(re.search(sys.argv[1], s) for s in said):
        x1, y1, x2, y2 = map(int, re.search(r"bounds=\"\[(\d+),(\d+)\]\[(\d+),(\d+)\]\"", node).groups())
        if x2 > x1 and y2 > y1:
            print((x1 + x2) // 2, (y1 + y2) // 2)
            break
' "$1"
}
words() {
  screen | grep -oE '(text|content-desc)="[^"]+"' | cut -d'"' -f2
}
step=0
picture() {
  step=$((step + 1))
  adb exec-out screencap -p > "android-screens/$step-$1.png"
}
fail() {
  echo "FAILED: $1"
  picture failed
  screen > android-screens/failed.xml
  adb logcat -d > android-screens/logcat.txt
  words
  exit 1
}
wait_for() {
  for _ in $(seq 1 "${2:-30}"); do
    if [ -n "$(spot "$1")" ]; then echo "seen: $1"; return; fi
    sleep 1
  done
  fail "did not see: $1"
}
tap() {
  wait_for "$1" "${2:-30}"
  # shellcheck disable=SC2046
  adb shell input tap $(spot "$1")
}
unit() {
  curl -fs http://127.0.0.1:4120
}
unit_is() {
  for _ in $(seq 1 30); do
    if unit | grep -q "$1"; then echo "the unit has $1"; return; fi
    sleep 1
  done
  unit
  fail "the unit does not have $1"
}

# Right after the start the emulator may not be on its Wi-Fi yet.
for _ in $(seq 1 60); do
  if adb shell ip -4 addr show wlan0 | grep -q "inet 10\.0\.2\."; then break; fi
  sleep 1
done
adb shell ip -4 addr | grep inet
# The network of the emulator leads other addresses to this machine too, but only for datagrams.
adb root
timeout 60 adb wait-for-device
adb shell iptables -I OUTPUT -p udp --dport 12414 ! -d 10.0.2.2 -j DROP
adb unroot
sleep 2
timeout 60 adb wait-for-device
adb install -r "$apk"
if adb shell run-as "$app" true 2>/dev/null; then fail "the app is open to a debugger"; fi
adb shell am start -W -n "$app/.MainActivity"
wait_for "No air conditioner yet" 60
picture start
tap "^Add an air conditioner"
wait_for "Search the network"
picture devices
# The network of the emulator sometimes swallows every datagram of a search; the simulated unit
# prints the ones that arrive. Then the search is started again, as its user would do.
for turn in 1 2 3; do
  tap "Search the network"
  for _ in $(seq 1 10); do
    if [ -n "$(spot '^Add 10\.0\.2\.2|^Found no unit')" ]; then break; fi
    sleep 1
  done
  if [ -n "$(spot '^Add 10\.0\.2\.2')" ]; then break; fi
  echo "search $turn found nothing"
done
tap "^Add 10\.0\.2\.2"
wait_for "Room: 25°" 60
picture unit
tap "^Heat"
unit_is '"mode":"heat"'
tap "^Warmer"
unit_is '"targetTemperature":24.5'
tap "^AC: turn off"
unit_is '"power":false'
picture off

# The unit and its passcode are still there after a restart.
adb shell am force-stop "$app"
adb shell am start -W -n "$app/.MainActivity"
tap "^AC: turn on" 60
unit_is '"power":true'
picture restarted
# The change of the signing key: the update keeps the unit, and the old public key is out from then on.
openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj "/CN=Only for this test" -keyout - -out - 2> /dev/null > test-key.pem
bash scripts/sign.sh "$apk" rotated.apk < test-key.pem
adb install -r rotated.apk
adb shell am start -W -n "$app/.MainActivity"
tap "^AC: turn off" 60
unit_is '"power":false'
if adb install -r "$apk"; then fail "an APK with the old public key was accepted"; fi
openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj "/CN=A forger" -keyout - -out - 2> /dev/null > test-key.pem
bash scripts/sign.sh "$apk" forged.apk < test-key.pem
if adb install -r forged.apk; then fail "an APK of a forger with the old public key was accepted"; fi
picture updated
if adb logcat -d | grep -q "FATAL EXCEPTION.*$app"; then fail "the app crashed"; fi
if adb logcat -d | grep -E "0123456789AB|303132333435"; then fail "the passcode is in the system log"; fi
echo "The APK works."
