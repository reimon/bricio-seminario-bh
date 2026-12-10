# Guia de Moradia & Locação — Seminário Rev. Denoel Nicodemos Eller (BH)

Sistema web estático (leve, rápido, sem necessidade de build ou banco de dados) criado para facilitar a busca e escolha de um local para o Brício morar e cursar o Seminário Presbiteriano Rev. Denoel Nicodemos Eller (Rua Joviano Naves, 301 – Palmares, Belo Horizonte/MG).

## O que está consolidado no sistema

* **Mapa real interativo (Leaflet):** camadas *OpenStreetMap (Ruas BH)*, *Mapa Claro (Esri)* e *Satélite (Esri)*, anéis reais de 1 a 4 km, Linha 1 do Metrô, preços de aluguel direto nos pins de cada um dos 17 bairros, 10 igrejas IPB e 9 imobiliárias com endereço físico.
* **Rotas reais pelas ruas (OSRM):** clique em qualquer bairro, igreja, estação de metrô ou imobiliária para traçar o trajeto real pelas ruas de BH (a pé ou de carro/moto) até a Rua Joviano Naves, 301, com atalhos diretos para Google Maps e Waze.
* **Filtro de orçamento total & recomendação Top 3:** ajuste tipo de imóvel (Kitnet/1Q ou Apê 2–3Q), orçamento mensal total (aluguel + condomínio) e meio de transporte (incluindo filtro que evita cruzar o Anel Rodoviário a pé).
* **Busca direta para alugar:** links pré-filtrados por bairro na OLX, QuintoAndar, ZAP Imóveis e VivaReal + 10 imobiliárias locais com mensagem de WhatsApp preenchida automaticamente pelo orçamento selecionado (incluindo a **Casa Imóveis na mesma rua do Seminário**).
* **Caderno de imóveis visitados + Checklist + Comparador:** salva imóveis pesquisados, status, anotações e favoritos no `localStorage` do navegador e gera resumo pronto para colar no WhatsApp.
* **Seminário & Igrejas IPB:** contatos verificados (telefone, WhatsApp, e-mail, site, Instagram e cultos) + aviso de destaque sobre os **18 apartamentos para famílias e 22 alojamentos para solteiros** dentro do próprio campus.

---

## Como rodar localmente (teste rápido)

```bash
cd /Users/remon/devpro/bricio-seminario-bh
python3 -m http.server 8088
```

Abra `http://localhost:8088` no navegador.

---

## Deploy na LXC Linux no Proxmox (IP válido)

### Opção 1 — Nginx direto na LXC (Ubuntu / Debian — recomendado)

1. Copie a pasta do seu Mac para a LXC via `rsync` ou `scp`:

```bash
rsync -avz /Users/remon/devpro/bricio-seminario-bh/ root@SEU_IP_LXC:/root/bricio-seminario-bh/
```

2. Acesse a LXC por SSH e execute o instalador:

```bash
ssh root@SEU_IP_LXC
cd /root/bricio-seminario-bh
bash deploy/install-lxc.sh
```

Pronto! O site ficará publicado em `http://SEU_IP_LXC/` usando poucos MB de RAM.

### Opção 2 — Com domínio + HTTPS automático (Caddy)

Se apontar um domínio (ex.: `moradia.seudominio.com.br`) para o IP válido da LXC:

```bash
apt update && apt install -y caddy
cp -r /root/bricio-seminario-bh/{index.html,assets,css,js} /var/www/bricio-seminario-bh/
# Edite deploy/Caddyfile trocando ":80" pelo seu domínio
cp /root/bricio-seminario-bh/deploy/Caddyfile /etc/caddy/Caddyfile
systemctl restart caddy
```

### Opção 3 — Docker / Docker Compose na VPS do Proxmox (recomendado)

```bash
git clone https://github.com/reimon/bricio-seminario-bh.git
cd bricio-seminario-bh
docker compose up -d --build
```

* Por padrão o container sobe na porta **8080** (`http://SEU_IP_VPS:8080/`). Se quiser outra porta, defina `APP_PORT`:

```bash
APP_PORT=8090 docker compose up -d --build
```

* Para atualizar depois de um `git pull`:

```bash
git pull && docker compose up -d --build
```
