#!/bin/bash
# The text of a release: what changed since the last one, how to install it, how to check it.
set -euo pipefail
last=$(git describe --tags --abbrev=0 --match 'v[0-9]*' 2>/dev/null || true)
echo "## What changed"
echo
# Without an earlier release there is nothing to compare with: the latest few changes are shown.
if [ -n "$last" ]; then range=("$last..HEAD"); else range=(-n 5 HEAD); fi
git log --reverse --no-merges --invert-grep --grep='^Tools: ' --format='### %s%n%n%b' "${range[@]}"
cat <<EOF
## Install

- **Android:** download the \`.apk\` below and open it on the phone.
- **iPhone:** in the a-Shell mini app: \`curl -fsSL https://raw.githubusercontent.com/$GITHUB_REPOSITORY/main/iphone/install.sh | sh\`

## Check the files

The same files were tested before the release (the APK gets its final signature after that): the APK on an Android emulator and \`klima.py\` in a browser, both with a simulated unit.

\`\`\`
$(cat release/SHA256SUMS)
\`\`\`

The certificate that signs the APK, as SHA-256: \`$(tail -1 certificate.txt)\`

Proof that they were built from this repository: \`gh attestation verify <file> --repo $GITHUB_REPOSITORY\`

Noncommercial use only, see \`LICENSE\`.
EOF
