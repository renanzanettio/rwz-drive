# Setup no Termux (Android) — RWZ Drive

Este guia cobre a parte que a especificação original identificou como o
maior risco prático do projeto: rodar tudo dentro do Termux, no próprio
Samsung S21 FE.

## 1. Pacotes base

```bash
pkg update && pkg upgrade
pkg install nodejs git sqlite openssh cronie
npm install -g pnpm pm2
```

> **Importante sobre a versão do Node**: este projeto usa o módulo
> `node:sqlite`, embutido no Node.js a partir da v22 (sem flag desde a
> v22.13). Isso elimina qualquer necessidade de compilar módulo nativo
> pro banco de dados — mas exige Node **22.5 ou mais recente**. Confira com
> `node -v` depois de instalar; se o pacote `nodejs` do Termux vier com uma
> versão mais antiga, use `pkg install nodejs-lts` e confira de novo (o LTS
> do Termux normalmente já acompanha versões recentes o suficiente).

## 2. Termux:Boot (iniciar sozinho quando o celular ligar)

1. Instale o app **Termux:Boot** (F-Droid é a fonte recomendada; a versão
   da Play Store costuma ficar desatualizada).
2. Abra o Termux:Boot uma vez (só para o Android registrar a permissão).
3. Crie a pasta de boot e aponte para o script do projeto:

```bash
mkdir -p ~/.termux/boot
ln -s ~/rwz-drive/scripts/boot.sh ~/.termux/boot/boot.sh
```

4. Nas configurações do Android, **desative a otimização de bateria** para
   o Termux e para o Termux:Boot (Configurações → Apps → Termux → Bateria →
   Irrestrito). Sem isso, o Android pode matar o processo mesmo com
   `termux-wake-lock` ativo.
5. Reinicie o celular uma vez para testar. Depois, confira:

```bash
cat ~/boot.log
pm2 status
```

## 2.1. Portas usadas neste projeto

Se o celular já roda outros serviços via PM2 (ex.: outro app ocupando
3000/3001/3002), o RWZ Drive usa por padrão:

- `drive-api` → **3011** (`drive-api/.env` → `PORT`)
- `drive-web` → **3010** (via `PORT` no ambiente do PM2 / `.env`)

Ajuste livremente em `drive-api/.env` (`PORT`, `CORS_ORIGIN`) e no bloco
`env` do app `drive-web` em `ecosystem.config.js`, mantendo os dois
consistentes com `CORS_ORIGIN` e `API_INTERNAL_URL`. No `cloudflared`,
aponte o `ingress` para a porta do `drive-web` (3010 por padrão).

## 3. Clonando e instalando o projeto

**Importante:** instale as dependências direto no celular (não copie uma
pasta `node_modules` gerada no computador). Diferente de versões
anteriores deste projeto, hoje o `drive-api` **não tem nenhuma dependência
com binário nativo** — `bcryptjs` é JS puro e o banco usa `node:sqlite`,
embutido no próprio Node — então o `npm install` aqui deve ser rápido e
sem risco de falha de compilação. Mesmo assim, o hábito de instalar no
próprio dispositivo continua sendo a prática correta (evita qualquer
dependência transitiva futura assumir isso).

```bash
cd ~
git clone <url-do-seu-repositorio> rwz-drive
cd rwz-drive

cd drive-api
cp .env.example .env
# edite .env: gere um SESSION_SECRET aleatório, ajuste STORAGE_QUOTA_GB etc.
npm install
npm run build
cd ..

cd drive-web
cp .env.example .env
npm install
npm run build
cd ..
```

> **Se o `next build` travar, ficar horas rodando ou o Termux matar o
> processo (OOM)** — comum em celulares com pouca RAM livre, já que o
> webpack build do Next.js é pesado — não insista tentando buildar no
> aparelho. Pule direto para a seção **"Build no PC / deploy standalone"**
> logo abaixo. É a forma recomendada para este projeto, não um workaround
> improvisado. (Isso é específico do `drive-web` — o `drive-api` não usa
> webpack e o `npm install` dele deve ser rápido, sem compilação nativa.)

## 3.1. Build no PC / deploy standalone (recomendado para o `drive-web`)

O `next.config.js` já está configurado com `output: "standalone"`. Isso faz
o `next build` gerar uma pasta autocontida (`.next/standalone/`) com um
`server.js` mínimo e só os módulos realmente usados — sem depender do
`node_modules` completo nem do comando `next start` no destino.

Como o `drive-web` **não tem nenhuma dependência nativa** (diferente da
API), o resultado desse build é portável entre plataformas: pode compilar
no PC (Windows/Linux/Mac) e rodar o `server.js` gerado direto no Termux com
`node`, sem recompilar nada lá. É exatamente o fluxo que vocês já estavam
fazendo na prática — a diferença é copiar a pasta certa e rodar do jeito
certo.

**No PC:**

```bash
cd drive-web
cp .env.example .env      # ajuste API_INTERNAL_URL se necessário
npm install
npm run build
```

O comando monta `drive-web/.next/standalone/` com o servidor, os arquivos estáticos e a página offline. Copie a pasta inteira para `~/rwz-drive/drive-web/.next/standalone/` no celular, incluindo a subpasta oculta `.next/`.

**No celular**, não precisa rodar `npm install` nem `npm run build` para o
`drive-web` — o `ecosystem.config.js` já aponta para
`drive-web/.next/standalone/server.js`. Só suba com o PM2 normalmente (veja
a seção 4).

Sempre que o frontend mudar: repita o build no PC e sobrescreva a pasta
`.next/standalone/` no celular (`pm2 restart drive-web` depois).

## 4. Subindo com PM2

```bash
cd ~/rwz-drive
pm2 start ecosystem.config.js
pm2 save            # necessário para o `pm2 resurrect` funcionar no boot
```

## 5. Cloudflare Tunnel

```bash
pkg install cloudflared      # ou baixe o binário ARM64 releases do GitHub
cloudflared tunnel login
cloudflared tunnel create rwz-drive
cloudflared tunnel route dns rwz-drive drive.seudominio.com
```

Crie `~/.cloudflared/config.yml`:

```yaml
tunnel: rwz-drive
credentials-file: /data/data/com.termux/files/home/.cloudflared/<tunnel-id>.json

ingress:
  - hostname: drive.seudominio.com
    service: http://127.0.0.1:3010
  - service: http_status:404
```

Teste manualmente primeiro:

```bash
cloudflared tunnel run rwz-drive
```

Se funcionar, rode como serviço persistente (para reiniciar sozinho junto
com o boot): adicione a chamada no `scripts/boot.sh` (já há uma linha
comentada pronta para descomentar) ou configure-o como serviço systemd-like
via `termux-services` (`pkg install termux-services`).

## 6. Armazenamento físico e quota

- O storage vive dentro do próprio armazenamento interno do celular, em
  `~/rwz-drive/storage/` (caminho configurável via `STORAGE_PATH` no
  `.env` da API).
- Ajuste `STORAGE_QUOTA_GB` no `.env` da API conforme o espaço livre real
  do aparelho (a spec sugere começar em 30 GB e crescer depois).
- Não é necessário `termux-setup-storage` para o funcionamento do drive em
  si (ele não usa o storage compartilhado do Android) — mas é necessário
  se você quiser que o `scripts/backup.sh` salve os backups em um local
  visível fora do Termux (ex.: pasta acessível pelo app de Arquivos do
  Android). Rode `termux-setup-storage` uma vez e aceite a permissão.

## 7. Checklist final

- [ ] `pm2 status` mostra `drive-api` e `drive-web` como `online`
- [ ] `curl http://127.0.0.1:3011/health` responde `{"status":"ok"}`
- [ ] Reiniciar o celular e, sem abrir o Termux manualmente, os processos
      voltam sozinhos (`pm2 status` depois de um tempo confirma)
- [ ] Acesso pela URL pública do Cloudflare Tunnel funciona no navegador
      de outro dispositivo (fora da rede local)
- [ ] Otimização de bateria desativada para Termux e Termux:Boot
- [ ] `pm2 save` foi executado pelo menos uma vez após o primeiro `pm2 start`

## Nota sobre `node:sqlite`

O módulo é classificado pelo próprio Node.js como "Release Candidate"
(estável o suficiente para a API não mudar mais, mas ainda sob avaliação) e
emite um aviso `ExperimentalWarning` no console ao iniciar — isso é
esperado, não é erro, e não impede o funcionamento. Se algum dia isso virar
um problema real (bug do módulo, mudança de comportamento entre versões do
Node), a alternativa sem nenhuma compilação nativa é o `sql.js` (SQLite
compilado para WebAssembly), ao custo de manter o banco em memória e
persistir em disco manualmente a cada escrita. Não foi necessário neste
projeto, mas fica documentado.


## Cinema

1. Atualize e compile a API e o web. A API aplica a migração de Cinema ao iniciar. Mantenha os dados e o arquivo de configuração da instalação.
2. No RWZ, abra **Assistir → Cinema → Manifests salvos**. Cole o endereço completo do addon, incluindo o trecho de configuração antes de `manifest.json`, se houver. Os links ficam salvos na sua conta. O addon precisa permitir consultas do navegador por CORS. Em um Drive HTTPS, use um manifest HTTPS.
3. Pesquise pelo nome em **Busca universal · Cinemeta** ou escolha um catálogo do addon. Selecione o provedor em **Fonte de vídeo**. O catálogo identifica o título e os episódios. A fonte escolhida determina se há uma cópia disponível.
4. Escolha **Assistir agora**, **Criar Jam** ou **Salvar no Drive**. Na Jam, configure se os alunos também podem controlar a reprodução e envie o convite da sala. Para usar depois, aguarde a confirmação do download. A transferência continua no servidor se você fechar a página. Filmes entram em Filmes, episódios em Séries / título / temporada.

### Motor de torrents

Links HTTP e HTTPS para arquivos de vídeo funcionam com a API do Drive. Para magnets BitTorrent v1 ou fontes Stremio com `infoHash`, execute o servidor de streaming do Stremio em um aparelho acessível pela API do Drive. Os alunos usam apenas o navegador. O RWZ pede o arquivo pelo índice indicado pelo addon e transmite os intervalos de bytes solicitados pelo player.

- Com o serviço na mesma máquina da API, o endereço padrão é `http://127.0.0.1:11470`.
- Com a API no Termux e o serviço em outro computador, habilite o acesso ao serviço pela rede local, coloque o endereço da máquina no `drive-api/.env` (por exemplo, `STREMIO_SERVER_URL=http://192.168.1.20:11470`) e reinicie a API. Mantenha o servidor de streaming acessível pelo Drive durante a aula.
- O motor usa sua descoberta de pares. Se o addon exigir um tracker específico, adicione o endereço exato dele em `CINEMA_TRACKERS` no mesmo arquivo, separando vários endereços por vírgulas.

O tempo de início depende dos pares e da conexão. O player usa os codecs do navegador. Para uma aula sem depender de pares no horário, salve e confira a reprodução com antecedência. Esta versão aceita arquivos de vídeo, magnets e infoHash. Fontes que só oferecem HLS, páginas externas ou cabeçalhos especiais exigem outra versão do vídeo.

[Stremio Service](https://www.stremio.com/download-service) · [Servidor oficial em Docker](https://github.com/Stremio/server-docker)

### Temporadas, histórico e canais online

Em **Cinema**, abra a série, escolha a temporada em **Download da temporada** e clique em **Salvar temporada no Drive**. A API continua processando a fila se você fechar a página e volta a verificar os itens pendentes quando reinicia. Acompanhe os contadores no mesmo título. Episódios disponíveis para uma nova tentativa aparecem na lista de pendências.

Em **Seu histórico**, abra um título para continuar de onde parou. A conta guarda o ponto do filme e marca os episódios que você terminou por streaming. O canal de TV continua seguindo seu relógio ao vivo.

Para montar uma grade online, abra uma série no Cinema, selecione as temporadas desejadas e clique em **Disponibilizar no Modo TV**. A primeira preparação lê as durações. Repita para as outras séries, abra **Modo TV** e crie ou edite o canal. Selecione os títulos marcados como Cinema e escolha a ordem. Os vídeos passam pela fonte configurada, sem ocupar a coleção do Drive. O botão **Jam do canal** usa a mesma programação. A disponibilidade da transmissão depende da fonte e, para torrents, do servidor de streaming e dos pares.

### Downloads, modo offline

Abra **Downloads** na barra lateral ou em **Mais** no celular. A fila do servidor guarda transferências de filmes e episódios agrupados por série. Fechar a aba permite que a API continue trabalhando. Se a API reiniciar, ela tenta novamente os arquivos interrompidos desde o início. Em Downloads é possível cancelar transferências na fila ou em andamento e repetir itens cancelados ou com falha.

Para levar um filme ou episódio em uma viagem, toque em **Baixar no aparelho** e confirme na tela **Neste aparelho**. Use HTTPS e aguarde a confirmação antes de fechar essa tela. O RWZ usa o armazenamento privado do navegador e registra uma tela de reprodução offline. Abra o mesmo endereço do RWZ com o mesmo navegador ou app instalado durante a viagem. A posição da reprodução offline fica nesse aparelho. Limpar os dados do site remove as cópias.

Em **Assistir online**, use **Manifest deste vídeo** para continuar pelo mesmo identificador de episódio em outra fonte salva. No Modo TV, use **Fonte desta série** abaixo da programação atual. A troca vale para a série naquela grade e mantém o horário do canal. Prefira edições com duração semelhante.
