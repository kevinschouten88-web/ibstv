#!/usr/bin/env bash
# Zet een gebouwd app-bestand in de map apps/ van deze branch.
set -e
FILE="$1"
git config user.name "github-actions"
git config user.email "github-actions@users.noreply.github.com"
for i in 1 2 3 4 5; do
  git fetch -q origin tv-remote
  git reset -q --hard origin/tv-remote
  mkdir -p apps
  cp "/tmp/$FILE" "apps/$FILE"
  git add -f "apps/$FILE"
  git commit -qm "Gebouwd: $FILE [skip ci]" || { echo "Al aanwezig"; exit 0; }
  git push -q origin HEAD:tv-remote && exit 0
  sleep 5
done
exit 1
