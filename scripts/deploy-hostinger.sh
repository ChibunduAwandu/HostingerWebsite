#!/usr/bin/env bash
set -euo pipefail

: "${HOSTINGER_HOST:?Set HOSTINGER_HOST}"
: "${HOSTINGER_PORT:?Set HOSTINGER_PORT}"
: "${HOSTINGER_USER:?Set HOSTINGER_USER}"
: "${HOSTINGER_PATH:?Set HOSTINGER_PATH}"
[[ "$HOSTINGER_HOST" =~ ^[a-zA-Z0-9.-]+$ ]] || exit 2
[[ "$HOSTINGER_PORT" =~ ^[0-9]+$ ]] || exit 2
[[ "$HOSTINGER_USER" =~ ^[a-zA-Z0-9_-]+$ ]] || exit 2
[[ "$HOSTINGER_PATH" =~ ^/home/[a-zA-Z0-9_./-]+/public_html/?$ ]] || exit 2
[[ "$HOSTINGER_PATH" != *'..'* ]] || exit 2

ssh_args=(-p "$HOSTINGER_PORT" -o BatchMode=yes -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=15)
if [[ -n "${HOSTINGER_KEY:-}" ]]; then ssh_args+=(-i "$HOSTINGER_KEY"); fi
remote="${HOSTINGER_USER}@${HOSTINGER_HOST}"
destination="${HOSTINGER_PATH%/}"
release="$(date -u +%Y%m%dT%H%M%SZ)-$(git rev-parse --short HEAD)"
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT

# An explicit allowlist keeps old photos, PHP, and site configuration out of this release.
for directory in assets models licenses vigil; do cp -R "dist/$directory" "$stage/$directory"; done
for file in index.html favicon.svg site.webmanifest robots.txt sitemap.xml Chibundu_Awandu_Resume.pdf social-card.jpg; do cp "dist/$file" "$stage/$file"; done
printf -v rsh '%q ' ssh "${ssh_args[@]}"

# Files earlier releases published that the site no longer links to. The upload never deletes
# anything, so each is named here and removed only once the new page is live. The backup
# taken before the upload keeps a copy of every one.
retired=(
  Chibundu_Awandu_2026_Resume.pdf
  contact.php
  apple-logo.png
  belveder-trading.png
  profile-avatar.png
  og-preview.svg
  social-preview.png
  models/hand.glb
  models/go2.glb
  models/panda.glb
  models/panda-motion.glb
  models/manifest.json
  asset-previews/hand.webp
  asset-previews/go2.webp
  asset-previews/board.webp
  asset-previews/car.webp
  asset-previews/panda.webp
  asset-previews/server.webp
  licenses/shadow_hand.txt
  licenses/unitree_go2.txt
  licenses/franka_emika_panda.txt
  licenses/ibm-plex-mono-OFL.txt
  licenses/manrope-OFL.txt
  licenses/khronos-marks.txt
)
for file in "${retired[@]}"; do
  if [[ -e "$stage/$file" ]]; then
    printf 'Refusing to retire %s: this release ships it.\n' "$file" >&2
    exit 2
  fi
done
printf -v retire_list '%q ' "${retired[@]}"

if [[ "${DEPLOY_DRY_RUN:-0}" == 1 ]]; then
  rsync -rtn --omit-dir-times --itemize-changes --exclude=index.html -e "$rsh" "$stage/" "$remote:$destination/"
  printf 'Dry run: index.html would be replaced atomically after asset upload.\n'
  ssh "${ssh_args[@]}" "$remote" "cd '$destination' && for file in $retire_list; do if [ -e \"\$file\" ]; then printf 'Dry run: would remove retired file %s\\n' \"\$file\"; fi; done"
  exit 0
fi

# The backup is outside public_html, including configuration files omitted from the upload.
ssh "${ssh_args[@]}" "$remote" "test -d '$destination' && mkdir -p ~/site-backups && tar -czf ~/site-backups/collection-$release.tar.gz -C '$destination' ."
rsync -rt --omit-dir-times --itemize-changes --exclude=index.html -e "$rsh" "$stage/" "$remote:$destination/"
rsync -rt -e "$rsh" "$stage/index.html" "$remote:$destination/index.$release.tmp"
ssh "${ssh_args[@]}" "$remote" "mv '$destination/index.$release.tmp' '$destination/index.html'"
ssh "${ssh_args[@]}" "$remote" "cd '$destination' && rm -f -- $retire_list"
printf 'Published %s. Backup: ~/site-backups/collection-%s.tar.gz\n' "$release" "$release"
