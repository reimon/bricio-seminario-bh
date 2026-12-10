#!/usr/bin/env bash
set -euo pipefail

# Instalador rápido para LXC Ubuntu / Debian no Proxmox
# Uso: sudo bash deploy/install-lxc.sh

APP_DIR="/var/www/bricio-seminario-bh"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"

if [[ "${EUID}" -ne 0 ]]; then
  echo "Execute como root: sudo bash deploy/install-lxc.sh"
  exit 1
fi

echo "==> Instalando Nginx (se necessário)..."
apt-get update -qq
apt-get install -y -qq nginx

echo "==> Publicando arquivos em ${APP_DIR}..."
mkdir -p "${APP_DIR}"
rm -rf "${APP_DIR}/assets" "${APP_DIR}/css" "${APP_DIR}/js"
cp "${PROJECT_ROOT}/index.html" "${APP_DIR}/index.html"
cp -r "${PROJECT_ROOT}/assets" "${PROJECT_ROOT}/css" "${PROJECT_ROOT}/js" "${APP_DIR}/"
chown -R www-data:www-data "${APP_DIR}"

echo "==> Configurando Nginx..."
mkdir -p /etc/nginx/bricio-auth
rm -f /etc/nginx/bricio-auth/auth.conf /etc/nginx/bricio-auth/.htpasswd
if [[ -f "${PROJECT_ROOT}/deploy/auth/auth.conf" ]]; then
  cp "${PROJECT_ROOT}/deploy/auth/auth.conf" "${PROJECT_ROOT}/deploy/auth/.htpasswd" /etc/nginx/bricio-auth/
fi
cp "${PROJECT_ROOT}/deploy/nginx.conf" /etc/nginx/sites-available/bricio-seminario-bh
rm -f /etc/nginx/sites-enabled/default
ln -sf /etc/nginx/sites-available/bricio-seminario-bh /etc/nginx/sites-enabled/bricio-seminario-bh

nginx -t
systemctl enable nginx >/dev/null 2>&1 || true
systemctl restart nginx

PUBLIC_IP="$(hostname -I | awk '{print $1}')"
echo ""
echo "Deploy concluído com sucesso!"
echo "Acesse em: http://${PUBLIC_IP}/"
echo "(Se apontar um domínio para este IP, pode ativar HTTPS com: apt install certbot python3-certbot-nginx && certbot --nginx -d seu-dominio.com.br)"
