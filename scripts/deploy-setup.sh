#!/usr/bin/env bash
# Saves the Cloudflare deploy credentials once, for `npm run deploy`.
# The file lives outside the repo, readable only by you; the token is
# typed hidden and never passes through the command line or shell history.
set -euo pipefail

dir="${XDG_CONFIG_HOME:-$HOME/.config}/kardabra-deploy"
file="$dir/credentials"

read -rsp 'Cloudflare API token (hidden): ' token
echo
read -rp 'Cloudflare account ID: ' account
if [ -z "$token" ] || [ -z "$account" ]; then
  echo 'deploy:setup: both are needed. Nothing was saved.' >&2
  exit 1
fi

umask 077
mkdir -p "$dir"
# A folder made earlier may be looser; umask only covers new paths.
chmod 700 "$dir"
# A fresh file (600 from the umask) renamed over the old one: the token is
# never written into an existing file that others could read, a failed
# write leaves the old file whole, and a symlink there is replaced, not followed.
tmp=$(mktemp "$dir/credentials.XXXXXX")
trap 'rm -f -- "$tmp"' EXIT
printf 'CLOUDFLARE_API_TOKEN=%s\nCLOUDFLARE_ACCOUNT_ID=%s\n' \
  "$token" "$account" >"$tmp"
mv -f -- "$tmp" "$file"
echo "Saved to $file. Run npm run deploy."
