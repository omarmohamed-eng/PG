#!/usr/bin/env bash
# Lets this server read the GitHub repository after it is made private, using a read-only deploy key.
#   1) bash use-deploy-key.sh         -> creates the key (once) and prints the PUBLIC key to add in GitHub
#   2) add it in GitHub: repo > Settings > Deploy keys > Add deploy key (leave "Allow write access" OFF)
#   3) bash use-deploy-key.sh test    -> checks access and switches the server to use the key
# The private key never leaves this server. A public key is safe to show.
set -euo pipefail
DIR=${DIGITELL_DIR:-/opt/digitell-ops}; KEY=/root/.ssh/digitell_deploy; REPO=omarmohamed-eng/pg
mkdir -p /root/.ssh && chmod 700 /root/.ssh
if [ ! -f "$KEY" ]; then ssh-keygen -t ed25519 -N '' -C "digitell-ops server (read-only)" -f "$KEY" -q; fi
grep -q 'Host github-digitell' /root/.ssh/config 2>/dev/null || printf '\nHost github-digitell\n  HostName github.com\n  User git\n  IdentityFile %s\n  IdentitiesOnly yes\n' "$KEY" >> /root/.ssh/config
ssh-keygen -F github.com >/dev/null 2>&1 || ssh-keyscan -t ed25519 github.com >> /root/.ssh/known_hosts 2>/dev/null
if [ "${1:-}" = test ]; then
  if git ls-remote "github-digitell:$REPO.git" digitell-ops >/dev/null 2>&1; then
    git -C "$DIR" remote set-url origin "github-digitell:$REPO.git"
    echo "OK: the server reads the repository with the deploy key. You can now make the repository private."
  else echo "Not working yet: add the public key below in GitHub (Settings > Deploy keys), then run this again with: test"; cat "$KEY.pub"; exit 1; fi
else
  echo "Add this PUBLIC key in GitHub: $REPO > Settings > Deploy keys > Add deploy key (write access OFF):"; echo; cat "$KEY.pub"; echo
  echo "Then run: bash $DIR/deploy/server/use-deploy-key.sh test"
fi
