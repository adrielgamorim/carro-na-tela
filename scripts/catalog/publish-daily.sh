#!/usr/bin/env bash
# Publishes the daily's data to main (.github/workflows/daily.yml, step
# "Publicar os dados no main"):
#
# - The deploy key (DAILY_DEPLOY_KEY, the ruleset's exception for main) only
#   exists on disk for the `git push` itself, and is removed right after:
#   no dependency code (npm ci, the builds, wrangler in the next step) runs
#   with it. Fetching needs no key: the repository is public.
# - main may have moved during the run, which takes hours. The data commit is
#   replayed on top of it without the files build:catalog generates (so a
#   gallery deleted on main cannot stop the rebase), the catalog is then
#   regenerated from the merged code and data, the build is checked, and the
#   push is retried. In data files both sides changed, the daily's wins.
#
# Writes changed=true to $GITHUB_OUTPUT when it pushed, for the deploy step.
# Outside GitHub Actions it pushes to the origin as configured (tests).
set -euo pipefail

output="${GITHUB_OUTPUT:-/dev/null}"
# What `npm run build:catalog` writes (scripts/catalog/build-index.ts). The rest
# of public/catalog (wmi.json, fuel-prices.json, imprensa/) comes from other
# scripts and is replayed like the data.
generated=(public/catalog/index.json public/catalog/equipamentos.json public/catalog/galeria public/catalog/marcas public/catalog/historico)

if [ "${GITHUB_ACTIONS:-}" = "true" ] && [ -z "${DEPLOY_KEY:-}" ]; then
  echo "::error::Falta o segredo DAILY_DEPLOY_KEY: sem ele não dá para publicar no main (scripts/setup-github-daily.sh)."
  exit 1
fi

key=""
cleanup() {
  if [ -n "$key" ]; then rm -f "$key"; fi
}
trap cleanup EXIT

push() {
  if [ -z "${DEPLOY_KEY:-}" ]; then
    git push -q origin HEAD:main
    return
  fi
  local tmp="${RUNNER_TEMP:-$(mktemp -d)}"
  key="$tmp/deploy_key"
  (umask 077 && printf '%s\n' "$DEPLOY_KEY" > "$key")
  # GitHub's published ed25519 host key (SHA256:+DiY3wvvV6TuJJhbpZisF/zLDA0zPMSvHdkr4UvCOqU),
  # so the push never trusts whatever answers on first use.
  local known="$tmp/known_hosts"
  echo "github.com ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl" > "$known"
  local status=0
  GIT_SSH_COMMAND="ssh -i $key -o IdentitiesOnly=yes -o UserKnownHostsFile=$known -o StrictHostKeyChecking=yes" \
    git push -q "git@github.com:${GITHUB_REPOSITORY}.git" HEAD:main || status=$?
  rm -f "$key"
  key=""
  return "$status"
}

git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
message="Atualização diária $(date -u +%Y-%m-%d)"
git add data public/catalog
if git diff --cached --quiet; then
  echo "Nada mudou."
  # The site still has to build, as before this script.
  npm run -s build
  exit 0
fi
git commit -q -m "$message"

for attempt in 1 2 3; do
  # What main was when this commit was made (or last replayed).
  base=$(git rev-parse HEAD~1)
  git fetch -q origin main
  if ! git merge-base --is-ancestor origin/main HEAD; then
    echo "O main andou durante a execução: o commit dos dados vai para cima dele."
    # Leave the generated files out of the replay: they are made again below.
    rm -rf "${generated[@]}"
    for path in "${generated[@]}"; do
      if git cat-file -e "$base:$path" 2>/dev/null; then git checkout -q "$base" -- "$path"; fi
    done
    git add -A -- public/catalog
    git commit -q --amend --allow-empty --no-edit
    git rebase -q --empty=keep --keep-empty -X theirs origin/main
    if git diff --name-only "$base" origin/main | grep -qx "package-lock.json"; then npm ci; fi
    # From main's code and the merged data.
    npm run -s build:catalog
    git add data public/catalog
    git commit -q --amend --allow-empty --no-edit
    if git diff --quiet origin/main HEAD; then
      echo "Com o main novo, os dados da daily não mudam nada."
      exit 0
    fi
  fi
  # The site the deploy step publishes, built from exactly what is pushed.
  npm run -s build
  if push; then
    echo "changed=true" >> "$output"
    exit 0
  fi
  echo "O push foi recusado (tentativa $attempt de 3)."
done
echo "::error::Não consegui publicar os dados no main."
exit 1
