# Guia de Moradia & Locação — Seminário Rev. Denoel Nicodemos Eller (BH)

Sistema web estático (leve, rápido, sem necessidade de build ou banco de dados) criado para facilitar a busca e escolha de um local para o Brício morar e cursar o Seminário Presbiteriano Rev. Denoel Nicodemos Eller (Rua Joviano Naves, 301 – Palmares, Belo Horizonte/MG).

## O que está consolidado no sistema

* **Mapa interativo (Leaflet):** mapa claro (OpenFreeMap), com opção de OpenStreetMap, Esri e satélite, anéis de 1 a 4 km, Linha 1 do Metrô, faixas de aluguel nos 23 bairros, 10 igrejas IPB e as imobiliárias com endereço físico. O botão **Ampliar mapa** abre o mapa na tela toda (Esc ou **Reduzir** para voltar).
* **Rotas pelas ruas (OSRM / FOSSGIS):** trajeto a pé ou de carro até a Rua Joviano Naves, 301, com atalhos para Google Maps e Waze. Nos bairros, a rota sai do centro do bairro.
* **Filtro de orçamento e Top 3:** tipo de imóvel, orçamento mensal total e meio de transporte, com opção de evitar a travessia do Anel Rodoviário a pé.
* **Anúncios reais:** 217 anúncios de aluguel do QuintoAndar vistos em 10/12/2026, com preço, rua e link. Aparecem no mapa (na rua do anúncio) e na aba "Anúncios Reais", seguindo os filtros do topo. Imóveis saem do ar rápido: confira o link. Para atualizar, refaça a coleta e troque `js/anuncios.js`.
* **Vídeo "Como usar":** botão no topo abre um vídeo de 47 s explicando o guia (`assets/video/`).
* **Referências de preço:** 67 perfis típicos por bairro com valores **estimados**. Não são anúncios, e os pinos no mapa têm posição aproximada no bairro. O preço da moradia no campus aparece como "a consultar".
* **Busca para alugar:** links por bairro nos portais e 18 imobiliárias locais com mensagem de WhatsApp pronta.
* **Caderno de imóveis:** anúncios reais com data de verificação, custo mensal, custo de entrada, garantia, nota da visita e itens para o Elyan (escola, posto de saúde, pediatra). Permite comparar até 3 imóveis.
* **Seminário e igrejas IPB:** contatos, cultos e aviso sobre os 18 apartamentos para famílias e 22 alojamentos para solteiros no campus.

### Como o caderno é compartilhado

O caderno fica no `localStorage` de cada navegador. "Compartilhar caderno" copia um link com uma cópia da lista; quem abre escolhe se quer juntar ao próprio caderno. Não há sincronização automática: depois de mudar algo, envie um novo link. Remoções não são propagadas. Os dados ficam no próprio link, então envie só para a família.

---

## Como rodar localmente (teste rápido)

```bash
cd bricio-seminario-bh
python3 -m http.server 8088
```

Abra `http://localhost:8088` no navegador.

Testes (Node 22+, sem instalar dependências): `node --test test/*.mjs`

Ao alterar CSS ou JS, o Nginx já faz o navegador conferir a versão nova. O `?v=3` nos endereços serve para descartar o cache de versões anteriores; se um dia mudar esse número, mude em `index.html`, `js/app.js` e `js/map.js` ao mesmo tempo.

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

* Por padrão o container sobe na porta **8090** (`http://SEU_IP_VPS:8090/`). Se quiser outra porta, defina `APP_PORT`:

```bash
APP_PORT=8085 docker compose up -d --build
```

* Para atualizar depois de um `git pull`:

```bash
git pull && docker compose up -d --build
```

---

## Privacidade: senha e HTTPS

O site tem nomes e foto da família. Ele já pede aos buscadores para não ser indexado (`noindex`), mas isso não impede o acesso de quem tem o endereço.

**Senha** (Docker ou Nginx na LXC):

```bash
bash deploy/definir-senha.sh familia
```

O script pede a senha e mostra como aplicar. Os arquivos gerados ficam fora do Git. No Caddy direto na LXC, use o bloco `basic_auth` do `deploy/Caddyfile`.

**HTTPS com Docker** (exige um domínio apontando para o servidor e as portas 80 e 443 livres):

```bash
DOMAIN=moradia.seudominio.com.br APP_PORT=127.0.0.1:8090 \
  docker compose -f docker-compose.yml -f docker-compose.https.yml up -d --build
```

Use os dois juntos: sem HTTPS, a senha trafega aberta na rede.
