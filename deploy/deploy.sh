#!/usr/bin/env bash
# Runs on the VM. Called by GitHub Actions over SSH (the deploy key is locked to this script),
# or by hand: ~/club-logbook/deploy/deploy.sh
# Updates the code to origin/main, rebuilds and restarts the container, checks it answers.
# Data lives in the Docker volume and .env is untracked, so neither is touched.
set -euo pipefail

main() {
  cd "$(dirname "$(readlink -f "$0")")/.."
  exec 9>/tmp/akz-deploy.lock
  flock -w 600 9

  echo "== $(date -Is) deploying (requested: ${SSH_ORIGINAL_COMMAND:-manual})"
  git fetch --quiet origin main
  git reset --hard origin/main
  echo "== now at $(git log -1 --format='%h %s')"

  # the pull may have changed this script: continue with the new version
  if [ "${AKZ_DEPLOY_REEXEC:-}" != 1 ]; then
    flock -u 9
    AKZ_DEPLOY_REEXEC=1 exec "$(readlink -f "$0")" "$@"
  fi

  test -f .env || { echo "missing .env (copy .env.example and set AKZ_ADMIN_PASSWORD)"; exit 1; }
  # the site's domain: AKZ_DOMAIN in .env (keja-rejsy.pl on the new VM), else the old one
  local DOMAIN; DOMAIN=$(sed -n 's/^AKZ_DOMAIN=//p' .env | tail -n 1 | tr -d '"\r ')
  DOMAIN=${DOMAIN:-akz.ai4es.xyz}

  sudo docker compose up -d --build --remove-orphans
  sudo docker image prune -f >/dev/null

  sudo docker compose ps
  local ok=""
  for _ in $(seq 1 30); do
    if curl -fsS localhost:8090/healthz >/dev/null; then ok=1; break; fi
    sleep 2
  done
  if [ -z "$ok" ]; then
    echo "== app does not answer on localhost:8090"
    sudo docker compose logs --tail 80
    return 1
  fi
  echo "== app answers on localhost:8090"

  # nginx must forward the domain to that same port (a mismatch shows up as 502)
  sudo python3 deploy/nginx_akz.py "$DOMAIN" 8090
  local code=""
  for _ in $(seq 1 10); do
    code=$(curl -s -o /dev/null -w '%{http_code}' --resolve "$DOMAIN:443:127.0.0.1" "https://$DOMAIN/healthz" || true)
    [ "$code" = 200 ] && break
    sleep 2
  done
  echo "== https://$DOMAIN/healthz through nginx: $code"
  if [ "$code" != 200 ]; then
    echo "== nginx error log:"; sudo tail -n 8 /var/log/nginx/error.log || true
    return 1
  fi
  echo "== healthy"
  echo "== page load times (inside the VM):"
  for u in / /app.js /voyages.js /api/me "/api/col?path=canvas"; do
    curl -s -o /dev/null -w "   %{http_code} %{size_download}B %{time_total}s  $u\n" --max-time 30 "localhost:8090$u" || echo "   FAILED $u"; done
  echo "== container:"; sudo docker stats --no-stream --format '   cpu {{.CPUPerc}}  mem {{.MemUsage}}' $(sudo docker compose ps -q) 2>/dev/null || true
  sudo docker compose exec -T akz sh -c 'du -sh /data /data/blobs /data/db.json 2>/dev/null; ls /data/blobs | wc -l' 2>/dev/null | sed 's/^/   /' || true
  echo "== last server log lines:"; sudo docker compose logs --tail 60 --timestamps 2>&1 | sed 's/^/   /'
  echo "== disk:"; df -h / | tail -1
  sudo docker system df 2>/dev/null | sed 's/^/   /'
  local vol; vol=$(sudo docker volume inspect -f '{{.Mountpoint}}' "$(basename "$PWD")_akz-data" 2>/dev/null || true)
  [ -n "$vol" ] && echo "   site data (photos, voyages): $(sudo du -sh "$vol" | cut -f1)"
  return 0
}

# the whole function is read before git reset can rewrite this file
main "$@"
