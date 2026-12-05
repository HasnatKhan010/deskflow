#!/usr/bin/env bash
# Runs every test and demonstration against the running Compose stack and records the output in evidence/.
set -u -o pipefail
mkdir -p evidence
FAILED=0
export COMPOSE_PROGRESS=quiet

# run <file> <command...> : echoes the command, runs it and saves both to evidence/<file>.txt
run() {
  local file="evidence/$1.txt"
  shift
  echo "\$ $*" | tee -a "$file"
  eval "$*" 2>&1 | tee -a "$file"
  local status=${PIPESTATUS[0]}
  if [ "$status" -ne 0 ]; then
    echo "!! command failed with status $status" | tee -a "$file"
    FAILED=1
  fi
}
api() { echo "docker compose exec -T api $*"; }
reset_limits() { docker compose exec -T redis sh -c "redis-cli --scan --pattern 'ratelimit:*' | xargs -r redis-cli del" >/dev/null; }
PS_FORMAT='table {{.Service}}\t{{.Image}}\t{{.Status}}'

run 01-compose-ps "docker compose ps --format '$PS_FORMAT'"
run 02-seed "$(api npm run seed --silent)"
sleep 8
run 03-topics "docker compose exec -T kafka /opt/kafka/bin/kafka-topics.sh --bootstrap-server kafka:9092 --describe --topic ticket.events"
run 03-topics "docker compose exec -T kafka /opt/kafka/bin/kafka-topics.sh --bootstrap-server kafka:9092 --list"
run 04-api-test "$(api node scripts/apiTest.js)"
reset_limits
run 05-tenant-test "$(api node scripts/tenantTest.js)"
reset_limits
run 06-acceptance "$(api node scripts/acceptance.js)"
sleep 5
run 07-notification-log "docker compose logs --no-color --no-log-prefix notification-service | grep -E 'EMAIL SENT|duplicate event' | tail -n 8"
run 08-audit-log "docker compose logs --no-color --no-log-prefix audit-service | grep 'audit entry' | tail -n 6"
run 09-ordering "$(api node scripts/orderingCheck.js)"
run 10-consumer-groups "docker compose exec -T kafka /opt/kafka/bin/kafka-consumer-groups.sh --bootstrap-server kafka:9092 --describe --all-groups 2>/dev/null | grep -E 'GROUP|notification-service|audit-service' | awk '{print \$1, \$2, \$3, \$4, \$5, \$6}' | column -t"

# Postman collection, executed with Newman (Postman's command-line runner)
reset_limits
run 11-newman "npx --yes newman@6.2.3 run postman/DeskFlow.postman_collection.json --delay-request 400 --color off --reporters cli,json --reporter-json-export evidence/newman.json"
reset_limits

run 12-request-log "docker compose logs --no-color --no-log-prefix api | grep 'viva-demo-123' | head -n 1"

# Step 6: Redis stopped
run 13-redis-down "docker compose stop redis"
run 13-redis-down "docker compose ps -a --format '$PS_FORMAT'"
run 13-redis-down "$(api node scripts/acceptance.js redis-down)"
run 13-redis-down "curl -si --max-time 8 http://localhost:3000/health/ready; echo"
run 14-redis-log "docker compose logs --no-color --no-log-prefix api | grep -m 3 'redis unavailable'"
run 15-redis-back "docker compose start redis"
sleep 8
run 15-redis-back "curl -s --max-time 8 http://localhost:3000/health/ready; echo"

# Kafka stopped
run 16-kafka-down "docker compose stop kafka"
run 16-kafka-down "$(api node scripts/acceptance.js kafka-down)"
run 17-kafka-back "docker compose start kafka"
sleep 25
run 17-kafka-back "$(api node scripts/acceptance.js kafka-back)"
sleep 20

# Step 7: dead-letter topic
SINCE=$(date -u +%Y-%m-%dT%H:%M:%SZ)
run 18-fail-notify "FAIL_NOTIFY=true docker compose up -d --no-deps notification-service"
sleep 15
run 18-fail-notify "$(api node scripts/acceptance.js fail-notify)"
run 19-fail-notify-log "docker compose logs --no-color --no-log-prefix --since $SINCE notification-service | grep -E 'FAIL_NOTIFY|notification failed|retry |dead-letter' | tail -n 9"
run 20-dlq "$(api node scripts/readDlq.js)"
run 21-fail-notify-off "docker compose up -d --no-deps notification-service"
sleep 10

run 22-compose-ps-final "docker compose ps --format '$PS_FORMAT'"
exit $FAILED
