#!/usr/bin/env bash
# Горасчёт — автоустановка и управление.
#
# Установка на чистый Ubuntu-сервер (от root):
#   bash <(curl -fsSL https://raw.githubusercontent.com/gorecvpn/Goraschet/main/install.sh)
# После установки управление — команда: goraschet
#
# Автоматический режим (без вопросов) — через переменные окружения:
#   GORASCHET_NONINTERACTIVE=1  не задавать вопросов, брать значения по умолчанию
#   GORASCHET_DOMAIN            домен (пусто — без домена)
#   GORASCHET_ADMIN_EMAIL       e-mail администратора платформы
#   GORASCHET_REGISTRATION      true/false — самостоятельная регистрация (по умолчанию true)
#   GORASCHET_TRIAL_DAYS        пробный период, дней (по умолчанию 7)
#   GORASCHET_SEED              true/false — загрузить демо-данные
#   GORASCHET_HTTPS             auto/caddy/external/none — как настроить HTTPS
#   GORASCHET_PORT              порт приложения на сервере (по умолчанию 3000)
#   GORASCHET_DIR               каталог установки (по умолчанию /opt/goraschet)
#   GORASCHET_REPO, GORASCHET_BRANCH  источник кода
set -Eeuo pipefail
umask 022

APP_DIR="${GORASCHET_DIR:-/opt/goraschet}"
REPO_URL="${GORASCHET_REPO:-https://github.com/gorecvpn/Goraschet.git}"
BRANCH="${GORASCHET_BRANCH:-main}"
STATE_FILE="$APP_DIR/.install-state"
ENV_FILE="$APP_DIR/.env"
BACKUPS_DIR="$APP_DIR/backups"
CADDY_DIR="$APP_DIR/deploy/caddy"
COMMAND_PATH=/usr/local/bin/goraschet

# ───────────────────────────── вывод ─────────────────────────────
if [[ -t 1 && "${NO_COLOR:-}" == "" && "${TERM:-dumb}" != dumb ]]; then
  C_RESET=$'\e[0m'; C_RED=$'\e[31m'; C_GREEN=$'\e[32m'; C_YELLOW=$'\e[33m'
  C_CYAN=$'\e[36m'; C_BOLD=$'\e[1m'; C_DIM=$'\e[2m'; C_BLUE=$'\e[34m'
else
  C_RESET=''; C_RED=''; C_GREEN=''; C_YELLOW=''; C_CYAN=''; C_BOLD=''; C_DIM=''; C_BLUE=''
fi

info() { printf '%s[•]%s %s\n' "$C_BLUE" "$C_RESET" "$*"; }
ok()   { printf '%s[✓]%s %s\n' "$C_GREEN" "$C_RESET" "$*"; }
warn() { printf '%s[!]%s %s\n' "$C_YELLOW" "$C_RESET" "$*"; }
err()  { printf '%s[✗]%s %s\n' "$C_RED" "$C_RESET" "$*" >&2; }
die()  { err "$*"; exit 1; }
step() { printf '\n%s%s━━ %s ━━%s\n' "$C_BOLD" "$C_CYAN" "$*" "$C_RESET"; }

banner() {
  printf '\n%s%s' "$C_BOLD" "$C_CYAN"
  cat <<'EOF'
   ██████╗  ██████╗ ██████╗  █████╗ ███████╗ ██████╗██╗  ██╗███████╗████████╗
  ██╔════╝ ██╔═══██╗██╔══██╗██╔══██╗██╔════╝██╔════╝██║  ██║██╔════╝╚══██╔══╝
  ██║  ███╗██║   ██║██████╔╝███████║███████╗██║     ███████║█████╗     ██║
  ██║   ██║██║   ██║██╔══██╗██╔══██║╚════██║██║     ██╔══██║██╔══╝     ██║
  ╚██████╔╝╚██████╔╝██║  ██║██║  ██║███████║╚██████╗██║  ██║███████╗   ██║
   ╚═════╝  ╚═════╝ ╚═╝  ╚═╝╚═╝  ╚═╝╚══════╝ ╚═════╝╚═╝  ╚═╝╚══════╝   ╚═╝
EOF
  printf '%s' "$C_RESET"
  printf '  %sУчёт рассрочки без процентов и штрафов%s\n\n' "$C_DIM" "$C_RESET"
}

# ───────────────────────────── ввод ─────────────────────────────
HAS_TTY=0
if [[ -r /dev/tty ]] && (: </dev/tty) 2>/dev/null; then HAS_TTY=1; fi
INTERACTIVE=1
if [[ "${GORASCHET_NONINTERACTIVE:-}" =~ ^(1|true|yes)$ ]] || [[ $HAS_TTY -eq 0 ]]; then INTERACTIVE=0; fi

# ask VAR "Вопрос" "по умолчанию"
ask() {
  local __var="$1" prompt="$2" def="${3:-}" answer=''
  if [[ $INTERACTIVE -eq 0 ]]; then printf -v "$__var" '%s' "$def"; return 0; fi
  if [[ -n "$def" ]]; then
    printf '%s%s%s %s[%s]%s: ' "$C_BOLD" "$prompt" "$C_RESET" "$C_DIM" "$def" "$C_RESET" >/dev/tty
  else
    printf '%s%s%s: ' "$C_BOLD" "$prompt" "$C_RESET" >/dev/tty
  fi
  IFS= read -r answer </dev/tty || answer=''
  [[ -n "$answer" ]] || answer="$def"
  printf -v "$__var" '%s' "$answer"
}

# ask_yesno "Вопрос" y|n → код 0, если «да»
ask_yesno() {
  local prompt="$1" def="${2:-y}" answer=''
  if [[ $INTERACTIVE -eq 0 ]]; then [[ "$def" == y ]]; return; fi
  while true; do
    if [[ "$def" == y ]]; then
      printf '%s%s%s %s[Д/н]%s: ' "$C_BOLD" "$prompt" "$C_RESET" "$C_DIM" "$C_RESET" >/dev/tty
    else
      printf '%s%s%s %s[д/Н]%s: ' "$C_BOLD" "$prompt" "$C_RESET" "$C_DIM" "$C_RESET" >/dev/tty
    fi
    IFS= read -r answer </dev/tty || answer=''
    answer="${answer:-$def}"
    case "${answer,,}" in
      y | yes | д | да) return 0 ;;
      n | no | н | нет) return 1 ;;
      *) printf 'Ответьте «д» или «н».\n' >/dev/tty ;;
    esac
  done
}

pause() {
  local _x=""
  [[ $INTERACTIVE -eq 1 ]] || return 0
  printf '\n%sEnter — продолжить%s ' "$C_DIM" "$C_RESET" >/dev/tty
  IFS= read -r _x </dev/tty || true
}

# ───────────────────────────── проверки ─────────────────────────────
valid_domain() {
  [[ "$1" =~ ^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$ ]]
}
valid_email() {
  [[ "$1" =~ ^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$ ]]
}
is_true() { [[ "${1,,}" =~ ^(1|true|yes|y|да|д)$ ]]; }

require_root() {
  [[ "${EUID:-$(id -u)}" -eq 0 ]] || die "Запустите скрипт от root (или через sudo)."
}

check_os() {
  [[ -r /etc/os-release ]] || die "Не удалось определить операционную систему."
  # shellcheck disable=SC1091
  . /etc/os-release
  case "${ID:-}" in
    ubuntu | debian) ok "Система: ${PRETTY_NAME:-$ID}" ;;
    *)
      if [[ " ${ID_LIKE:-} " == *" debian "* ]]; then
        warn "Система ${PRETTY_NAME:-$ID} — не Ubuntu, но основана на Debian. Продолжаю."
      else
        die "Поддерживается Ubuntu 22.04/24.04 (и Debian). Обнаружено: ${PRETTY_NAME:-unknown}"
      fi
      ;;
  esac
  case "$(uname -m)" in
    x86_64 | aarch64 | arm64) ;;
    *) die "Неподдерживаемая архитектура: $(uname -m)" ;;
  esac
}

check_resources() {
  local mem disk
  mem="$(awk '/MemTotal/ {print int($2 / 1024)}' /proc/meminfo)"
  disk="$(df -Pm / | awk 'NR==2 {print $4}')"
  info "Ресурсы: RAM ${mem} МБ, свободно на диске ${disk} МБ."
  if ((mem < 900)); then
    warn "Мало памяти для сборки (нужно от 1 ГБ). Проверьте, что есть swap."
  fi
  ((disk >= 3000)) || die "Недостаточно места: нужно минимум 3 ГБ свободного диска."
}

# Кто слушает порт → имя процесса (пусто, если порт свободен)
port_owner() {
  local port="$1" line=''
  if command -v ss >/dev/null 2>&1; then
    line="$(ss -ltnpH "( sport = :$port )" 2>/dev/null | head -n1 || true)"
    if [[ "$line" =~ \"([^\"]+)\" ]]; then printf '%s' "${BASH_REMATCH[1]}"; return 0; fi
    [[ -z "$line" ]] || printf 'занят'
  elif command -v lsof >/dev/null 2>&1; then
    lsof -nP -iTCP:"$port" -sTCP:LISTEN 2>/dev/null | awk 'NR==2 {print $1}'
  fi
}

port_in_use() { [[ -n "$(port_owner "$1")" ]]; }

# Если порт держит docker-proxy, определяем веб-сервер по образу контейнера
web_server_kind() {
  local owners="$1" img
  if [[ "$owners" == *docker-proxy* ]] && command -v docker >/dev/null 2>&1; then
    img="$(docker ps --format '{{.Image}} {{.Ports}}' 2>/dev/null | grep -E ':(80|443)->' | awk '{print $1}' | tr '\n' ' ' || true)"
    owners="$owners $img"
  fi
  printf '%s' "$owners"
}

public_ip() {
  local ip=''
  ip="$(curl -4 -fsS --max-time 8 https://api.ipify.org 2>/dev/null || true)"
  [[ -n "$ip" ]] || ip="$(curl -4 -fsS --max-time 8 https://ifconfig.me 2>/dev/null || true)"
  [[ -n "$ip" ]] || ip="$(hostname -I 2>/dev/null | awk '{print $1}')"
  printf '%s' "$ip"
}

resolve_domain() {
  local d="$1"
  if command -v dig >/dev/null 2>&1; then
    dig +short A "$d" 2>/dev/null | grep -E '^[0-9.]+$' || true
  else
    getent ahostsv4 "$d" 2>/dev/null | awk '{print $1}' | sort -u || true
  fi
}

# 0 — домен указывает на этот сервер
check_dns() {
  local domain="$1" ip="$2" resolved
  resolved="$(resolve_domain "$domain" | sort -u | tr '\n' ' ')"
  if [[ -z "${resolved// /}" ]]; then
    warn "Домен $domain пока не резолвится. Добавьте A-запись → $ip у регистратора."
    return 1
  fi
  if [[ " $resolved " == *" $ip "* ]]; then
    ok "DNS: $domain → $ip"
    return 0
  fi
  warn "DNS: $domain указывает на ${resolved% }, а IP этого сервера — $ip."
  warn "Пока запись не исправлена, HTTPS-сертификат не выпустится."
  return 1
}

# ───────────────────────────── пакеты и Docker ─────────────────────────────
install_packages() {
  local pkgs=() p
  for p in curl git openssl; do command -v "$p" >/dev/null 2>&1 || pkgs+=("$p"); done
  dpkg -s ca-certificates >/dev/null 2>&1 || pkgs+=(ca-certificates)
  command -v ss >/dev/null 2>&1 || pkgs+=(iproute2)
  command -v dig >/dev/null 2>&1 || pkgs+=(dnsutils)
  if ((${#pkgs[@]})); then
    info "Устанавливаю пакеты: ${pkgs[*]}"
    export DEBIAN_FRONTEND=noninteractive
    apt-get update -y >/dev/null
    apt-get install -y "${pkgs[@]}" >/dev/null
  fi
  ok "Базовые пакеты на месте."
}

install_docker() {
  if command -v docker >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; then
    ok "Docker и Docker Compose уже установлены: $(docker --version | cut -d, -f1)."
  else
    info "Устанавливаю Docker и Docker Compose…"
    export DEBIAN_FRONTEND=noninteractive
    curl -fsSL https://get.docker.com -o /tmp/get-docker.sh || die "Не удалось скачать установщик Docker."
    sh /tmp/get-docker.sh >/dev/null || die "Установка Docker не удалась."
    rm -f /tmp/get-docker.sh
    if ! docker compose version >/dev/null 2>&1; then
      apt-get install -y docker-compose-plugin >/dev/null 2>&1 || true
    fi
    docker compose version >/dev/null 2>&1 || die "Docker Compose v2 не установлен."
    ok "Docker установлен: $(docker --version | cut -d, -f1)."
  fi
  # нужен Compose с поддержкой !override (2.24+)
  local cv
  cv="$(docker compose version --short 2>/dev/null | sed 's/^v//')"
  if [[ "$cv" =~ ^([0-9]+)\.([0-9]+) ]] && ((BASH_REMATCH[1] < 2 || (BASH_REMATCH[1] == 2 && BASH_REMATCH[2] < 24))); then
    die "Нужен Docker Compose 2.24 или новее (установлен $cv). Обновите: apt-get install --only-upgrade docker-compose-plugin"
  fi
  if command -v systemctl >/dev/null 2>&1; then
    systemctl enable --now docker >/dev/null 2>&1 || true
  fi
  docker info >/dev/null 2>&1 || die "Docker не запущен (docker info завершился с ошибкой)."
}

# ───────────────────────────── состояние и compose ─────────────────────────────
STATE_DOMAIN=''
STATE_HTTPS='none' # caddy | external | none
STATE_PORT='3000'
STATE_BIND='0.0.0.0'

load_state() {
  STATE_DOMAIN=''; STATE_HTTPS='none'; STATE_PORT='3000'; STATE_BIND='0.0.0.0'
  [[ -f "$STATE_FILE" ]] || return 0
  local k v
  while IFS='=' read -r k v; do
    case "$k" in
      DOMAIN) STATE_DOMAIN="$v" ;;
      HTTPS) STATE_HTTPS="$v" ;;
      PORT) STATE_PORT="$v" ;;
      BIND) STATE_BIND="$v" ;;
    esac
  done <"$STATE_FILE"
}

save_state() {
  printf 'DOMAIN=%s\nHTTPS=%s\nPORT=%s\nBIND=%s\n' "$STATE_DOMAIN" "$STATE_HTTPS" "$STATE_PORT" "$STATE_BIND" >"$STATE_FILE"
}

dc() {
  local files=(-f docker-compose.yml)
  [[ -f "$APP_DIR/docker-compose.install.yml" ]] && files+=(-f docker-compose.install.yml)
  if [[ "$STATE_HTTPS" == caddy && -f "$CADDY_DIR/docker-compose.caddy.yml" ]]; then
    files+=(-f "$CADDY_DIR/docker-compose.caddy.yml")
  fi
  (cd "$APP_DIR" && docker compose --project-name goraschet "${files[@]}" "$@")
}

write_override() {
  cat >"$APP_DIR/docker-compose.install.yml" <<EOF
# Создано установщиком Горасчёта. Привязка порта приложения к адресу сервера.
services:
  app:
    ports: !override
      - "${STATE_BIND}:\${APP_PORT:-3000}:3000"
EOF
}

write_caddy() {
  mkdir -p "$CADDY_DIR"
  cat >"$CADDY_DIR/Caddyfile" <<'EOF'
{$GORASCHET_DOMAIN} {
	encode zstd gzip
	reverse_proxy app:3000
	header {
		Strict-Transport-Security "max-age=31536000"
		X-Content-Type-Options nosniff
		Referrer-Policy strict-origin-when-cross-origin
	}
}
EOF
  cat >"$CADDY_DIR/docker-compose.caddy.yml" <<'EOF'
# Создано установщиком Горасчёта: Caddy с автоматическим HTTPS (Let's Encrypt).
services:
  caddy:
    image: caddy:2-alpine
    restart: unless-stopped
    ports:
      - "80:80"
      - "443:443"
      - "443:443/udp"
    environment:
      GORASCHET_DOMAIN: ${GORASCHET_DOMAIN:-localhost}
    volumes:
      - ./deploy/caddy/Caddyfile:/etc/caddy/Caddyfile:ro
      - caddy_data:/data
      - caddy_config:/config
    depends_on:
      - app

volumes:
  caddy_data:
  caddy_config:
EOF
}

app_url() {
  load_state
  if [[ -n "$STATE_DOMAIN" && "$STATE_HTTPS" != none ]]; then
    printf 'https://%s' "$STATE_DOMAIN"
  elif [[ -n "$STATE_DOMAIN" ]]; then
    printf 'http://%s:%s' "$STATE_DOMAIN" "$STATE_PORT"
  else
    printf 'http://%s:%s' "$(public_ip)" "$STATE_PORT"
  fi
}

wait_app() {
  local port="$1" i code=''
  info "Жду запуска приложения…"
  for ((i = 1; i <= 90; i++)); do
    code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "http://127.0.0.1:${port}/login" || true)"
    if [[ "$code" == 200 ]]; then ok "Приложение отвечает."; return 0; fi
    sleep 2
  done
  err "Приложение не ответило за 3 минуты. Последние логи:"
  dc logs --tail 40 app || true
  return 1
}

# ───────────────────────────── файрвол ─────────────────────────────
ufw_active() {
  command -v ufw >/dev/null 2>&1 && ufw status 2>/dev/null | grep -q '^Status: active'
}

setup_firewall() {
  if ! ufw_active; then info "ufw не активен — правила файрвола не меняю."; return 0; fi
  if [[ "$STATE_HTTPS" == caddy ]]; then
    ufw allow 80/tcp >/dev/null
    ufw allow 443/tcp >/dev/null
    ok "ufw: открыты порты 80 и 443."
  elif [[ "$STATE_BIND" == 0.0.0.0 ]]; then
    ufw allow "${STATE_PORT}/tcp" >/dev/null
    ok "ufw: открыт порт ${STATE_PORT}."
  else
    info "Приложение доступно только через локальный прокси — порты не открываю."
  fi
}

# ───────────────────────────── подсказки для чужого веб-сервера ─────────────────────────────
print_external_snippet() {
  local domain="$1" port="$2" owner80="$3" owner443="$4" snippet
  printf '\n%sСуществующий веб-сервер не трогаю.%s Порт 80: %s, порт 443: %s.\n' "$C_BOLD" "$C_RESET" "${owner80:-свободен}" "${owner443:-свободен}"
  local kind
  kind="$(web_server_kind "$owner80 $owner443")"
  if [[ "$kind" == *nginx* ]]; then
    snippet="server {
    listen 80;
    server_name $domain;
    location / {
        proxy_pass http://127.0.0.1:$port;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
    }
}
# HTTPS: sudo certbot --nginx -d $domain"
    printf 'Добавьте в nginx (например, /etc/nginx/sites-available/goraschet), включите сайт и проверьте конфигурацию (nginx -t):\n\n'
  else
    snippet="$domain {
    reverse_proxy 127.0.0.1:$port
}"
    if [[ "$kind" == *caddy* ]]; then
      printf 'Добавьте в ваш Caddyfile этот блок и перезагрузите Caddy (systemctl reload caddy или caddy reload):\n\n'
    else
      printf 'Настройте проксирование %s → http://127.0.0.1:%s в вашем веб-сервере. Пример для Caddy:\n\n' "$domain" "$port"
    fi
  fi
  printf '%s%s%s\n\n' "$C_CYAN" "$snippet" "$C_RESET"
  printf '%s\n' "$snippet" >"$APP_DIR/proxy-snippet.txt"
  info "Этот текст сохранён в $APP_DIR/proxy-snippet.txt"
}

# ───────────────────────────── установка ─────────────────────────────
do_install() {
  require_root
  banner
  if [[ -f "$STATE_FILE" ]]; then
    warn "Горасчёт уже установлен в $APP_DIR."
    if [[ $INTERACTIVE -eq 1 ]] && ask_yesno "Открыть меню управления?" y; then menu; fi
    info "Управление: goraschet"
    exit 0
  fi

  step "1/8 Проверка сервера"
  check_os
  check_resources
  install_packages

  step "2/8 Настройки"
  local domain='' email='' reg='true' trial='7' seed='false' https_mode='' port="${GORASCHET_PORT:-3000}" ip
  ip="$(public_ip)"
  info "IP сервера: ${ip:-не определён}"

  if [[ -n "${GORASCHET_DOMAIN+x}" ]]; then
    domain="${GORASCHET_DOMAIN,,}"
  else
    ask domain "Домен для Горасчёта (например, rassrochka.example.ru; пусто — доступ по IP и порту)" ""
    domain="${domain,,}"
  fi
  domain="${domain#http://}"; domain="${domain#https://}"; domain="${domain%%/*}"
  while [[ -n "$domain" ]] && ! valid_domain "$domain"; do
    [[ $INTERACTIVE -eq 1 ]] || die "Некорректный домен: $domain"
    warn "Некорректный домен: $domain"
    ask domain "Введите домен ещё раз (пусто — без домена)" ""
    domain="${domain,,}"
  done
  if [[ -n "$domain" ]]; then check_dns "$domain" "$ip" || true; fi

  if [[ -n "${GORASCHET_ADMIN_EMAIL:-}" ]]; then
    email="$GORASCHET_ADMIN_EMAIL"
  else
    ask email "E-mail администратора платформы (раздел /admin; пусто — назначить позже)" ""
  fi
  while [[ -n "$email" ]] && ! valid_email "$email"; do
    [[ $INTERACTIVE -eq 1 ]] || die "Некорректный e-mail: $email"
    warn "Некорректный e-mail."
    ask email "E-mail администратора платформы" ""
  done

  if [[ -n "${GORASCHET_REGISTRATION:-}" ]]; then
    if is_true "$GORASCHET_REGISTRATION"; then reg=true; else reg=false; fi
  elif ask_yesno "Разрешить самостоятельную регистрацию организаций?" y; then reg=true; else reg=false; fi

  if [[ -n "${GORASCHET_TRIAL_DAYS:-}" ]]; then trial="$GORASCHET_TRIAL_DAYS"
  else ask trial "Пробный период новой организации, дней" "7"; fi
  [[ "$trial" =~ ^[0-9]{1,4}$ ]] || die "Пробный период должен быть числом дней."

  if [[ -n "${GORASCHET_SEED:-}" ]]; then
    if is_true "$GORASCHET_SEED"; then seed=true; else seed=false; fi
  elif ask_yesno "Загрузить демо-данные (демо-организация и тестовые входы)?" n; then seed=true; else seed=false; fi

  if ! { [[ "$port" =~ ^[0-9]{2,5}$ ]] && ((port >= 1024 && port <= 65535)); }; then die "Некорректный порт: $port"; fi
  while port_in_use "$port"; do
    warn "Порт $port уже занят ($(port_owner "$port"))."
    [[ $INTERACTIVE -eq 1 ]] || die "Выберите другой порт через GORASCHET_PORT."
    ask port "Другой порт для приложения" "$((port + 1))"
    [[ "$port" =~ ^[0-9]{2,5}$ ]] || port=3000
  done

  # HTTPS
  local owner80 owner443 busy=0 choice=''
  owner80="$(port_owner 80)"; owner443="$(port_owner 443)"
  [[ -z "$owner80" && -z "$owner443" ]] || busy=1
  https_mode="${GORASCHET_HTTPS:-auto}"
  case "$https_mode" in auto | caddy | external | none) ;; *) die "GORASCHET_HTTPS: допустимо auto, caddy, external или none." ;; esac
  if [[ -z "$domain" ]]; then
    https_mode=none
    info "Домен не указан — HTTPS не настраиваю, доступ будет по IP и порту $port."
  elif [[ "$https_mode" == auto ]]; then
    if [[ $busy -eq 0 ]]; then
      https_mode=caddy
      info "Порты 80 и 443 свободны — поставлю Caddy с автоматическим HTTPS."
    else
      warn "Порты 80/443 заняты другим веб-сервером (80: ${owner80:-свободен}, 443: ${owner443:-свободен})."
      https_mode=external
      if [[ $INTERACTIVE -eq 1 ]]; then
        printf '  1) Показать настройки для существующего веб-сервера (рекомендуется)\n  2) Без HTTPS — доступ по http://%s:%s\n' "$domain" "$port" >/dev/tty
        ask choice "Выберите вариант" "1"
        [[ "$choice" != 2 ]] || https_mode=none
      fi
    fi
  elif [[ "$https_mode" == caddy && $busy -eq 1 ]]; then
    warn "Запрошен Caddy, но порты 80/443 заняты (80: ${owner80:-свободен}, 443: ${owner443:-свободен}). Чужой сервер не трогаю."
    https_mode=external
  fi

  STATE_DOMAIN="$domain"; STATE_HTTPS="$https_mode"; STATE_PORT="$port"
  if [[ "$https_mode" == caddy || "$https_mode" == external ]]; then STATE_BIND=127.0.0.1; else STATE_BIND=0.0.0.0; fi

  local https_label='нет'
  case "$https_mode" in
    caddy) https_label="Caddy + Let's Encrypt" ;;
    external) https_label='через существующий веб-сервер' ;;
  esac
  printf '\n%sИтог:%s\n' "$C_BOLD" "$C_RESET"
  printf '  Домен:           %s\n' "${domain:-нет (по IP)}"
  printf '  HTTPS:           %s\n' "$https_label"
  printf '  Порт приложения: %s (%s)\n' "$port" "$STATE_BIND"
  printf '  Админ:           %s\n' "${email:-не указан}"
  printf '  Регистрация:     %s\n' "$reg"
  printf '  Пробный период:  %s дн.\n' "$trial"
  printf '  Демо-данные:     %s\n\n' "$seed"
  if [[ $INTERACTIVE -eq 1 ]] && ! ask_yesno "Начать установку?" y; then info "Отменено."; exit 0; fi

  step "3/8 Docker"
  install_docker

  step "4/8 Загрузка кода"
  if [[ -d "$APP_DIR/.git" ]]; then
    info "Каталог $APP_DIR уже есть — обновляю."
    git -C "$APP_DIR" fetch --quiet origin "$BRANCH"
    git -C "$APP_DIR" checkout --quiet -B "$BRANCH" "origin/$BRANCH"
  else
    if [[ -e "$APP_DIR" && -n "$(ls -A "$APP_DIR" 2>/dev/null)" ]]; then
      die "$APP_DIR существует и не пуст, но это не git-репозиторий."
    fi
    git clone --quiet --branch "$BRANCH" "$REPO_URL" "$APP_DIR"
  fi
  ok "Код в $APP_DIR ($(git -C "$APP_DIR" rev-parse --short HEAD))."

  step "5/8 Настройки (.env)"
  if [[ -f "$ENV_FILE" ]]; then
    warn "$ENV_FILE уже существует — оставляю как есть (пароли базы не меняю)."
  else
    local pg_pass cron_secret app_url_value
    pg_pass="$(openssl rand -hex 24)"
    cron_secret="$(openssl rand -hex 32)"
    if [[ -n "$domain" && "$https_mode" != none ]]; then app_url_value="https://$domain"
    elif [[ -n "$domain" ]]; then app_url_value="http://$domain:$port"
    else app_url_value="http://${ip:-localhost}:$port"; fi
    umask 077
    {
      printf '# Создано установщиком Горасчёта %s. Файл содержит секреты — не публикуйте.\n' "$(date '+%Y-%m-%d %H:%M')"
      printf 'POSTGRES_PASSWORD=%s\n' "$pg_pass"
      printf 'APP_PORT=%s\n' "$port"
      printf 'APP_TIMEZONE=%s\n' "${GORASCHET_TIMEZONE:-Europe/Moscow}"
      printf 'APP_URL=%s\n' "$app_url_value"
      printf 'TRIAL_DAYS=%s\n' "$trial"
      printf 'REGISTRATION_OPEN=%s\n' "$reg"
      printf 'SUPERADMIN_EMAILS=%s\n' "$email"
      printf 'CRON_SECRET=%s\n' "$cron_secret"
      printf 'WHATSAPP_PROVIDER=none\n'
      printf 'GREENAPI_URL=https://api.green-api.com\nGREENAPI_ID_INSTANCE=\nGREENAPI_TOKEN=\n'
      printf 'WHATSAPP_WEBHOOK_URL=\nWHATSAPP_WEBHOOK_TOKEN=\n'
      printf 'SEED_PASSWORD=\n'
      if [[ "$https_mode" == caddy ]]; then printf 'GORASCHET_DOMAIN=%s\n' "$domain"; fi
    } >"$ENV_FILE"
    umask 022
    unset pg_pass cron_secret
  fi
  chmod 600 "$ENV_FILE"
  ok ".env записан (права 600), пароли сгенерированы."
  save_state
  write_override
  if [[ "$https_mode" == caddy ]]; then write_caddy; fi
  # локальные файлы установщика не должны мешать git pull
  local gi="$APP_DIR/.git/info/exclude" f
  for f in .install-state docker-compose.install.yml deploy/ proxy-snippet.txt backups/; do
    grep -qxF "$f" "$gi" 2>/dev/null || printf '%s\n' "$f" >>"$gi"
  done

  step "6/8 Сборка и запуск"
  info "Собираю образы — это может занять несколько минут…"
  dc build || die "Сборка не удалась."
  dc up -d --remove-orphans || die "Не удалось запустить контейнеры."
  wait_app "$port" || die "Приложение не запустилось."
  ok "Миграции применены при старте приложения."

  step "7/8 Демо-данные и файрвол"
  if [[ "$seed" == true ]]; then
    info "Загружаю демо-данные…"
    if dc --profile seed run --rm seed; then
      ok "Демо-данные загружены. Вход: demo@goraschet.local (пароль demo12345, если не задан SEED_PASSWORD) — после знакомства смените пароль или удалите демо."
    else
      warn "Не удалось загрузить демо-данные. Повторить: goraschet seed"
    fi
  fi
  setup_firewall

  step "8/8 Команда управления"
  install_command
  ok "Команда goraschet установлена."

  printf '\n%s%sГотово! Горасчёт установлен.%s\n\n' "$C_BOLD" "$C_GREEN" "$C_RESET"
  case "$https_mode" in
    caddy)
      printf '  Адрес: %shttps://%s%s\n' "$C_BOLD" "$domain" "$C_RESET"
      info "Сертификат Let's Encrypt выпускается при первом открытии сайта (нужны DNS → $ip и открытые 80/443)."
      ;;
    external)
      printf '  Адрес после настройки прокси: %shttps://%s%s\n' "$C_BOLD" "$domain" "$C_RESET"
      printf '  Сейчас приложение слушает только 127.0.0.1:%s\n' "$port"
      print_external_snippet "$domain" "$port" "$owner80" "$owner443"
      ;;
    *)
      printf '  Адрес: %s%s%s\n' "$C_BOLD" "$(app_url)" "$C_RESET"
      ;;
  esac
  printf '  Регистрация: %s/register\n' "$(app_url)"
  if [[ -n "$email" ]]; then printf '  После регистрации с %s откроется /admin.\n' "$email"; fi
  printf '  Управление:  %sgoraschet%s\n\n' "$C_BOLD" "$C_RESET"

  if [[ $INTERACTIVE -eq 1 ]] && ask_yesno "Открыть меню управления?" y; then menu; fi
}

install_command() {
  # Команда управления — копия install.sh из склонированного репозитория.
  # Ничего не скачиваем: при запуске через bash <(curl …) исходник скрипта повторно не прочитать.
  if [[ -f "$APP_DIR/install.sh" ]]; then
    install -m 755 "$APP_DIR/install.sh" "$COMMAND_PATH"
  elif [[ -f "${BASH_SOURCE[0]}" && -r "${BASH_SOURCE[0]}" ]]; then
    install -m 755 "${BASH_SOURCE[0]}" "$APP_DIR/install.sh"
    install -m 755 "$APP_DIR/install.sh" "$COMMAND_PATH"
  else
    die "В $APP_DIR нет install.sh — обновите репозиторий (git pull) и запустите установку снова."
  fi
}

# ───────────────────────────── управление ─────────────────────────────
require_installed() {
  [[ -f "$STATE_FILE" ]] || die "Горасчёт не установлен (нет $STATE_FILE). Запустите установку."
  load_state
}

cmd_status() {
  require_installed
  printf '%sГорасчёт%s — %s\n' "$C_BOLD" "$C_RESET" "$APP_DIR"
  printf 'Адрес: %s\n' "$(app_url)"
  printf 'Версия: %s\n\n' "$(git -C "$APP_DIR" log -1 --format='%h %cd %s' --date=short 2>/dev/null || echo '?')"
  dc ps
  local code
  code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "http://127.0.0.1:${STATE_PORT}/login" || true)"
  if [[ "$code" == 200 ]]; then ok "Приложение отвечает (HTTP 200)."; else warn "Приложение не отвечает (HTTP ${code:-нет ответа})."; fi
}

cmd_logs() {
  require_installed
  dc logs --tail 200 -f "$@"
}

cmd_restart() { require_installed; dc restart "$@"; wait_app "$STATE_PORT"; }
cmd_stop()    { require_installed; dc stop; ok "Остановлено. Данные сохранены."; }
cmd_start()   { require_installed; dc up -d; wait_app "$STATE_PORT"; }

backup_now() {
  require_installed
  mkdir -p "$BACKUPS_DIR"
  local f
  f="$BACKUPS_DIR/goraschet-manual-$(date +%Y%m%d-%H%M%S).sql.gz"
  umask 077
  if dc exec -T db pg_dump -U goraschet goraschet | gzip >"$f" && gzip -t "$f"; then
    chmod 600 "$f"
    umask 022
    ok "Бэкап создан: $f ($(du -h "$f" | cut -f1))"
    printf '%s\n' "$f"
  else
    rm -f "$f"
    umask 022
    die "Не удалось сделать бэкап (запущена ли база?)."
  fi
}

BACKUP_LIST=()
list_backups() {
  require_installed
  local files=() f i=1
  mapfile -t files < <(find "$BACKUPS_DIR" -maxdepth 1 -type f -name 'goraschet-*.sql.gz' -printf '%T@ %p\n' 2>/dev/null | sort -rn | cut -d' ' -f2-)
  if ((${#files[@]} == 0)); then info "Бэкапов пока нет."; return 1; fi
  for f in "${files[@]}"; do
    printf '  %2d) %-52s %6s  %s\n' "$i" "$(basename "$f")" "$(du -h "$f" | cut -f1)" "$(date -r "$f" '+%d.%m.%Y %H:%M')"
    i=$((i + 1))
  done
  BACKUP_LIST=("${files[@]}")
}

restore_backup() {
  require_installed
  local choice="${1:-}" file=''
  BACKUP_LIST=()
  list_backups || return 0
  if [[ -z "$choice" ]]; then
    [[ $INTERACTIVE -eq 1 ]] || die "Укажите номер бэкапа: goraschet restore <номер>"
    ask choice "Номер бэкапа для восстановления (пусто — отмена)" ""
    [[ -n "$choice" ]] || return 0
  fi
  if [[ "$choice" =~ ^[0-9]+$ ]] && ((choice >= 1 && choice <= ${#BACKUP_LIST[@]})); then
    file="${BACKUP_LIST[$((choice - 1))]}"
  elif [[ -f "$BACKUPS_DIR/$(basename -- "$choice")" ]]; then
    file="$BACKUPS_DIR/$(basename -- "$choice")"
  else
    die "Бэкап не найден: $choice"
  fi
  gzip -t "$file" || die "Файл бэкапа повреждён: $file"
  warn "Восстановление заменит текущую базу содержимым $(basename "$file")."
  if [[ $INTERACTIVE -eq 1 ]]; then
    local phrase=''
    ask phrase "Для подтверждения введите ВОССТАНОВИТЬ" ""
    [[ "$phrase" == "ВОССТАНОВИТЬ" ]] || { info "Отменено."; return 0; }
  elif [[ "${GORASCHET_YES:-}" != 1 ]]; then
    die "В автоматическом режиме добавьте GORASCHET_YES=1 для подтверждения."
  fi
  info "Сохраняю текущую базу на всякий случай…"
  backup_now >/dev/null || true
  info "Останавливаю приложение…"
  dc stop app cron >/dev/null
  dc exec -T db psql -U goraschet -d postgres -v ON_ERROR_STOP=1 -c 'DROP DATABASE IF EXISTS goraschet WITH (FORCE);' -c 'CREATE DATABASE goraschet OWNER goraschet;' >/dev/null
  gunzip -c "$file" | dc exec -T db psql -U goraschet -d goraschet -v ON_ERROR_STOP=1 -q >/dev/null
  dc up -d >/dev/null
  wait_app "$STATE_PORT"
  ok "База восстановлена из $(basename "$file")."
}

cmd_update() {
  require_installed
  local before after
  before="$(git -C "$APP_DIR" rev-parse HEAD)"
  info "Проверяю обновления…"
  git -C "$APP_DIR" fetch --quiet origin "$BRANCH"
  after="$(git -C "$APP_DIR" rev-parse "origin/$BRANCH")"
  if [[ "$before" == "$after" ]]; then ok "Уже установлена последняя версия ($(git -C "$APP_DIR" rev-parse --short HEAD))."; return 0; fi
  git -C "$APP_DIR" log --oneline "$before..$after" | sed 's/^/  /'
  if [[ $INTERACTIVE -eq 1 ]] && ! ask_yesno "Обновить? Перед обновлением будет сделан бэкап базы." y; then info "Отменено."; return 0; fi
  backup_now >/dev/null
  if ! git -C "$APP_DIR" merge --ff-only --quiet "$after"; then
    err "Не удалось обновить код без слияния (git merge --ff-only). Возвращаю прежнюю версию."
    git -C "$APP_DIR" reset --hard --quiet "$before"
    return 1
  fi
  # Готовый образ собирает GitHub Actions и публикует в ghcr.io с тегом sha-<коммит>.
  # Берём именно тег текущего коммита: если сборка в GitHub ещё не закончилась, тега нет,
  # скачивание не удастся — и мы соберём образ на сервере, а не запустим старую версию.
  local pulled=0 short img target
  short="$(git -C "$APP_DIR" rev-parse --short=7 HEAD)"
  img="ghcr.io/gorecvpn/goraschet:sha-${short}"
  if [[ "${GORASCHET_BUILD_LOCAL:-}" != 1 ]]; then
    info "Скачиваю готовый образ…"
    # docker compose pull app скачивает образ, указанный в image: сервиса app.
    if GORASCHET_IMAGE="$img" dc pull app; then
      target="${GORASCHET_IMAGE:-}"
      if [[ -z "$target" && -f "$ENV_FILE" ]]; then
        target="$(sed -n 's/^GORASCHET_IMAGE=//p' "$ENV_FILE" | tail -n1)"
        target="$(printf '%s' "$target" | tr -d '[:space:]')"
      fi
      target="${target:-ghcr.io/gorecvpn/goraschet:latest}"
      if docker tag "$img" "$target"; then
        pulled=1
        ok "Готовый образ получен (sha-${short})."
      fi
    else
      warn "Готовый образ sha-${short} недоступен (ещё собирается в GitHub или нет доступа) — собираю на сервере."
    fi
  fi

  if [[ "$pulled" -eq 0 ]]; then
    info "Собираю новую версию…"
    if ! DOCKER_BUILDKIT=1 dc build app; then
      err "Сборка не удалась — возвращаю прежнюю версию."
      git -C "$APP_DIR" reset --hard --quiet "$before"
      return 1
    fi
  fi
  # файлы установщика могли обновиться — пересоздаём конфигурацию и команду
  write_override
  if [[ "$STATE_HTTPS" == caddy ]]; then write_caddy; fi
  if [[ "$pulled" -eq 1 ]]; then
    dc up -d --no-build --remove-orphans
  else
    dc up -d --remove-orphans
  fi
  if wait_app "$STATE_PORT"; then
    if [[ -f "$APP_DIR/install.sh" ]]; then install_command; fi
    ok "Обновлено до $(git -C "$APP_DIR" rev-parse --short HEAD)."
  else
    err "После обновления приложение не отвечает. Откат кода: cd $APP_DIR && git reset --hard ${before:0:12} && goraschet restart; база — из бэкапа (goraschet restore)."
    return 1
  fi
}

cmd_env() {
  require_installed
  if command -v "${EDITOR:-nano}" >/dev/null 2>&1; then "${EDITOR:-nano}" "$ENV_FILE"; else vi "$ENV_FILE"; fi
  chmod 600 "$ENV_FILE"
  if [[ $INTERACTIVE -eq 0 ]] || ask_yesno "Применить изменения (пересоздать контейнеры)?" y; then
    dc up -d --force-recreate
    wait_app "$STATE_PORT"
  fi
}

cmd_seed() {
  require_installed
  dc --profile seed run --rm seed
}

cmd_url() {
  require_installed
  printf '%s\n' "$(app_url)"
  if [[ -f "$APP_DIR/proxy-snippet.txt" && "$STATE_HTTPS" == external ]]; then
    printf '\nНастройки для вашего веб-сервера:\n'
    cat "$APP_DIR/proxy-snippet.txt"
  fi
}

cmd_uninstall() {
  require_installed
  warn "Удаление остановит Горасчёт и удалит контейнеры, базу данных, код и команду goraschet."
  if [[ $INTERACTIVE -eq 1 ]]; then
    local phrase=''
    ask phrase "Для подтверждения введите УДАЛИТЬ" ""
    [[ "$phrase" == "УДАЛИТЬ" ]] || { info "Отменено."; return 0; }
  elif [[ "${GORASCHET_YES:-}" != 1 ]]; then
    die "В автоматическом режиме добавьте GORASCHET_YES=1 для подтверждения."
  fi
  local keep
  keep="/root/goraschet-uninstall-$(date +%Y%m%d-%H%M%S)"
  mkdir -p "$keep" && chmod 700 "$keep"
  backup_now >/dev/null 2>&1 || warn "Бэкап базы не удался (возможно, база уже остановлена)."
  cp -a "$BACKUPS_DIR/." "$keep/" 2>/dev/null || true
  cp -a "$ENV_FILE" "$keep/.env" 2>/dev/null || true
  dc down -v --remove-orphans || true
  case "$APP_DIR" in
    / | /opt | /srv | /root | /home | '') die "Небезопасный каталог установки: $APP_DIR" ;;
    /*) rm -rf -- "$APP_DIR" ;;
    *) die "Каталог установки должен быть абсолютным путём: $APP_DIR" ;;
  esac
  rm -f -- "$COMMAND_PATH"
  ok "Горасчёт удалён. Бэкапы базы и .env сохранены в $keep"
  if [[ "$STATE_HTTPS" == external ]]; then info "Блок проксирования в вашем веб-сервере (если добавляли) удалите вручную."; fi
}

menu_header() {
  if [[ -t 1 && "${TERM:-dumb}" != dumb ]]; then clear; fi
  banner
  printf '  Адрес: %s%s%s    Версия: %s\n\n' "$C_BOLD" "$(app_url)" "$C_RESET" "$(git -C "$APP_DIR" rev-parse --short HEAD 2>/dev/null || echo '?')"
}

menu() {
  require_root
  require_installed
  [[ $HAS_TTY -eq 1 ]] || die "Меню работает только в терминале. Команды: goraschet help"
  INTERACTIVE=1
  local choice=''
  while true; do
    menu_header
    printf '  %s 1%s  Статус\n' "$C_CYAN" "$C_RESET"
    printf '  %s 2%s  Логи (Ctrl+C — выйти из логов)\n' "$C_CYAN" "$C_RESET"
    printf '  %s 3%s  Перезапустить\n' "$C_CYAN" "$C_RESET"
    printf '  %s 4%s  Остановить\n' "$C_CYAN" "$C_RESET"
    printf '  %s 5%s  Запустить\n' "$C_CYAN" "$C_RESET"
    printf '  %s 6%s  Обновить (с бэкапом)\n' "$C_CYAN" "$C_RESET"
    printf '  %s 7%s  Сделать бэкап сейчас\n' "$C_CYAN" "$C_RESET"
    printf '  %s 8%s  Список бэкапов\n' "$C_CYAN" "$C_RESET"
    printf '  %s 9%s  Восстановить из бэкапа\n' "$C_CYAN" "$C_RESET"
    printf '  %s10%s  Изменить настройки (.env)\n' "$C_CYAN" "$C_RESET"
    printf '  %s11%s  Показать адрес\n' "$C_CYAN" "$C_RESET"
    printf '  %s12%s  Загрузить демо-данные\n' "$C_CYAN" "$C_RESET"
    printf '  %s13%s  Удалить Горасчёт\n' "$C_RED" "$C_RESET"
    printf '  %s 0%s  Выход\n\n' "$C_CYAN" "$C_RESET"
    ask choice "Выберите пункт" ""
    printf '\n'
    case "$choice" in
      1) cmd_status || true ;;
      2) cmd_logs || true ;;
      3) cmd_restart || true ;;
      4) if ask_yesno "Остановить Горасчёт? Данные сохранятся." n; then cmd_stop || true; fi ;;
      5) cmd_start || true ;;
      6) cmd_update || true ;;
      7) backup_now >/dev/null || true ;;
      8) list_backups || true ;;
      9) restore_backup || true ;;
      10) cmd_env || true ;;
      11) cmd_url || true ;;
      12) cmd_seed || true ;;
      13) cmd_uninstall || true; [[ -f "$STATE_FILE" ]] || return 0 ;;
      0 | q | й) return 0 ;;
      *) warn "Нет такого пункта." ;;
    esac
    pause
  done
}

usage() {
  cat <<'EOF'
Горасчёт — управление.

  goraschet                 меню
  goraschet status          состояние контейнеров и приложения
  goraschet logs [сервис]   логи (app, db, cron, backup, caddy)
  goraschet restart         перезапустить
  goraschet stop | start    остановить / запустить
  goraschet update          обновить из GitHub (с бэкапом базы)
  goraschet backup          сделать бэкап базы сейчас
  goraschet backups         список бэкапов
  goraschet restore [N]     восстановить базу из бэкапа
  goraschet env             изменить .env
  goraschet url             показать адрес
  goraschet seed            загрузить демо-данные
  goraschet uninstall       удалить (с бэкапом)

Установка: bash <(curl -fsSL https://raw.githubusercontent.com/gorecvpn/Goraschet/main/install.sh)
EOF
}

on_error() {
  local code=$?
  err "Ошибка в строке $1 (код $code). Выполнение прервано."
  exit "$code"
}
trap 'on_error $LINENO' ERR

dispatch() {
  local cmd="$1"
  shift || true
  case "$cmd" in
    menu) menu ;;
    status) require_root; cmd_status ;;
    logs) require_root; cmd_logs "$@" ;;
    restart) require_root; cmd_restart "$@" ;;
    stop) require_root; cmd_stop ;;
    start) require_root; cmd_start ;;
    update) require_root; cmd_update ;;
    backup) require_root; backup_now >/dev/null ;;
    backups) require_root; list_backups || true ;;
    restore) require_root; restore_backup "${1:-}" ;;
    env) require_root; cmd_env ;;
    url) cmd_url ;;
    seed) require_root; cmd_seed ;;
    uninstall) require_root; cmd_uninstall ;;
    install) do_install ;;
    help | -h | --help) usage ;;
    *) usage; exit 2 ;;
  esac
}

main() {
  local name
  name="$(basename -- "$0")"
  if [[ "$name" == goraschet ]]; then
    dispatch "${1:-menu}" "${@:2}"
  elif [[ -z "${1:-}" ]]; then
    do_install
  else
    dispatch "$@"
  fi
}

main "$@"
