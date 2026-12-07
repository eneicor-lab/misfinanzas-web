#!/usr/bin/env bash
set -euo pipefail

# Resolve a completed Actions run before downloading its signed output.
build_run=${1:?Build run required}
source_sha=${2:?Source commit required}
destination=${3:?Artifact directory required}
repo=${GITHUB_REPOSITORY:?Repository required}
[[ "$build_run" =~ ^[0-9]+$ && "$source_sha" =~ ^[a-f0-9]{40}$ ]]

in_current_run=false
if [[ "${4:-}" == "--same-run" && "$build_run" == "${GITHUB_RUN_ID:-}" ]]; then
  in_current_run=true
fi
gh api "repos/$repo/actions/runs/$build_run" |
  jq -e --arg sha "$source_sha" --arg repo "$repo" --argjson current "$in_current_run" '
    (.conclusion == "success" or ($current and .status == "in_progress")) and
    .head_sha == $sha and
    (.head_branch == "integration/misfinanzas-2.7.6" or .head_branch == "fix/acceptance-276-finance-ux" or .head_branch == "fix/inc-mf-session-sync") and
    .path == ".github/workflows/qa-operations-276.yml" and
    .head_repository.full_name == $repo
  ' >/dev/null
git fetch --no-tags --depth=1 origin "$source_sha"
git diff --exit-code "$source_sha" HEAD -- web android package.json index.html
mkdir -p "$destination"
gh run download "$build_run" --repo "$repo" --name "signed-android-$source_sha" --dir "$destination"

source_dir="$PWD/web"
cd "$destination"
apk=MisFinanzas-2.7.6-signed.apk
test "$(cat COMMIT.txt)" = "$source_sha"
test "$(sha256sum "$apk")" = "$(cat SHA256SUMS.txt)"
sdk="${ANDROID_HOME:?Android SDK required}/build-tools/35.0.0"
"$sdk/apksigner" verify --print-certs "$apk" > SIGNATURE.txt
test "$(sed -n 's/^Signer #[0-9]* certificate SHA-256 digest: //p' SIGNATURE.txt)" = \
  08da57bab4097f2ae71f4093a14d220e44c660f456a152ee01f8d224ab73d94b
"$sdk/aapt" dump badging "$apk" | sed -n '1p' | grep -E "^package: name='co\.misfinanzas\.dev' versionCode='35' versionName='2.7.6'"

python3 - "$apk" "$source_dir" <<'PYTHON'
import sys
from pathlib import Path
from zipfile import ZipFile

root = Path(sys.argv[2])
with ZipFile(sys.argv[1]) as archive:
    for source in root.rglob('*'):
        if source.is_file():
            asset = 'assets/' + source.relative_to(root).as_posix()
            if archive.read(asset) != source.read_bytes():
                raise SystemExit(f'Packaged web resource differs: {asset}')
PYTHON
