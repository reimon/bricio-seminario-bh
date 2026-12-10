#!/usr/bin/env bash
set -euo pipefail

# Cria ou troca a senha do site. Uso: bash deploy/definir-senha.sh [usuario]
# Para remover a senha: apague deploy/auth/auth.conf e deploy/auth/.htpasswd e reinicie.

AUTH_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/auth"
USUARIO="${1:-familia}"

if [[ ! "${USUARIO}" =~ ^[A-Za-z0-9._-]+$ ]]; then
  echo "Use só letras, números, ponto, hífen ou sublinhado no usuário."
  exit 1
fi

read -rsp "Nova senha para '${USUARIO}': " SENHA
echo
if [[ ${#SENHA} -lt 8 ]]; then
  echo "Use pelo menos 8 caracteres."
  exit 1
fi

mkdir -p "${AUTH_DIR}"
HASH="$(printf '%s\n' "${SENHA}" | openssl passwd -apr1 -stdin)"
printf '%s:%s\n' "${USUARIO}" "${HASH}" > "${AUTH_DIR}/.htpasswd"
cat > "${AUTH_DIR}/auth.conf" <<'CONF'
auth_basic "Area da familia";
auth_basic_user_file /etc/nginx/bricio-auth/.htpasswd;
CONF
# O processo do Nginx roda com outro usuário e precisa ler os arquivos
chmod 755 "${AUTH_DIR}"
chmod 644 "${AUTH_DIR}/.htpasswd" "${AUTH_DIR}/auth.conf"

echo "Senha definida. Para aplicar:"
echo "  Docker: docker compose up -d --build && docker compose restart bricio-seminario-bh"
echo "  LXC:    sudo bash deploy/install-lxc.sh"
echo "Sem HTTPS a senha trafega aberta na rede; veja o README."
