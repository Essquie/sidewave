#!/data/data/com.termux/files/usr/bin/bash
# Pull the newest Groovy from GitHub. Your accounts and playlists (data/) are never touched.
cd "$(dirname "$0")" || exit 1
command -v git >/dev/null || { echo "Run first: pkg install git"; exit 1; }
[ -d .git ] || { echo "This folder is not a GitHub clone yet. Follow the GitHub setup steps first."; exit 1; }
before=$(git rev-parse HEAD)
git pull --ff-only || { echo; echo "Update failed. If you edited files on the phone, run: git stash   then try again."; exit 1; }
after=$(git rev-parse HEAD)
[ "$before" = "$after" ] && exit 0   # git already said "Already up to date."
echo; echo "What changed:"; git --no-pager log --oneline "$before..$after" | head -10
if ! python -m py_compile server.py; then
  echo "The new server.py has an error. Going back to the previous version."
  git reset --hard "$before"; exit 1
fi
echo; echo "Updated. Press Ctrl+C in the server session and start it again to use the new version."
