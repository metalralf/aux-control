#!/bin/bash
# Signs an APK with the secret key of the project:  sign.sh in.apk out.apk < key.pem
#
# key.pem holds a private key and its certificate. The first releases were signed with
# android/app/debug.keystore, which is public. The old key vouches for the new one here, so the app
# updates in place; from then on Android 9 and later refuses an update that has only the old key.
set -euo pipefail
umask 077
in=$1 out=$2
old="$(cd "$(dirname "$0")/.." && pwd)/android/app/debug.keystore"
tools="$ANDROID_HOME/build-tools/$(ls "$ANDROID_HOME/build-tools" | sort -V | tail -1)"
dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT

cat > "$dir/key.pem"
if ! openssl pkcs8 -topk8 -nocrypt -in "$dir/key.pem" -outform DER -out "$dir/key.pk8" 2> /dev/null ||
  ! openssl x509 -in "$dir/key.pem" -out "$dir/cert.pem" 2> /dev/null; then
  echo "The key is missing or damaged. It belongs in the ANDROID_KEY secret: see README.md." >&2
  exit 1
fi
first=(--ks "$old" --ks-key-alias androiddebugkey --ks-pass pass:android --key-pass pass:android)
# The new key takes over a permission that the app declares, so "permission" stays allowed.
new=(--key "$dir/key.pk8" --cert "$dir/cert.pem")
"$tools/apksigner" rotate --out "$dir/lineage" \
  --old-signer "${first[@]}" --set-rollback false --set-shared-uid false --set-auth false \
  --new-signer "${new[@]}"
"$tools/apksigner" sign --out "$out" --lineage "$dir/lineage" --rotation-min-sdk-version 28 \
  "${first[@]}" --next-signer "${new[@]}" "$in"
rm -f "$out.idsig"
# What Android 9 and later sees has to be the new key, and not the public one.
want=$(openssl x509 -in "$dir/cert.pem" -outform DER | sha256sum | cut -d' ' -f1)
"$tools/apksigner" verify --min-sdk-version 28 --print-certs "$out" > "$dir/seen"
grep -q "$want" "$dir/seen" || { cat "$dir/seen"; echo "The new key is not on the APK." >&2; exit 1; }
echo "$want"
