# Changelog

## Downloads, fontes alternativas e marcações de anime

- Fila do Drive e cache de áudio do YouTube com gerenciamento em Downloads.
- Filmes, episódios e músicas disponíveis offline no aparelho.
- Troca de manifest no Cinema e em séries do Modo TV.
- Botões por trecho de abertura e encerramento, com contagem opcional.

## Séries online no Modo TV, temporadas e histórico

- Séries e desenhos do Cinema podem entrar na grade de canais e nas Jams do Modo TV por streaming.
- O Cinema permite salvar uma temporada completa em segundo plano, com nova tentativa para episódios pendentes.
- O histórico da conta guarda episódios assistidos e o ponto de retomada de filmes e séries por streaming.

## Cinema

- Em Assistir, pesquise filmes e episódios pelo Cinemeta ou pelo catálogo de um addon salvo na conta.
- Reproduza uma fonte, abra uma Jam por convite ou importe o arquivo diretamente para Filmes ou Séries. A configuração de torrents está no guia do Termux.

## Player, Drive e canais ao vivo

- O player pode ocupar a janela inteira. Na Jam, os controles ficam sobre o vídeo e desaparecem após três segundos de inatividade.
- No Drive, o card inteiro abre a pasta ou o arquivo e mantém o menu de ações independente.
- O Modo TV prepara até três durações pendentes ao mesmo tempo. A opção **Jam do canal** compartilha a programação ao vivo por convite.

## Interface móvel do RWZ Drive

- Nova navegação por abas, histórico por URL, catálogo Assistir, controles de vídeo e guia do Modo TV. Marca e tema escuro atualizados.

## v1.0.0 — Primeira versão estável

### Núcleo do Drive
- Autenticação por sessão (cookie `HttpOnly`/`Secure`/`SameSite=Lax`),
  senha com hash `bcryptjs`.
- Pastas e arquivos com upload (streaming, sem carregar tudo na RAM),
  download, renomear, mover, excluir (soft delete).
- Upload de pasta inteira (preserva subpastas), com retry automático em
  falha de rede — cada arquivo numa requisição própria, não cancela o
  lote inteiro se um falhar.
- Download de pasta inteira em `.zip`, via streaming.
- Busca por nome, sobre metadados (nunca varre o filesystem).
- Preview de imagem/vídeo com suporte a `Range` (streaming parcial).
- Progresso de reprodução de vídeo sincronizado entre dispositivos (fica
  no banco do servidor, não no navegador).
- Banco SQLite (`node:sqlite`, embutido no Node — zero dependência de
  compilação nativa) em modo WAL.

### Compartilhamentos públicos
- Links de pasta (`/p/<token>`) ou arquivo único (`/f/<token>`), com token
  aleatório de alta entropia.
- Senha opcional, expiração configurável com três comportamentos
  (tornar privada / excluir conteúdo / bloquear só uploads).
- Permissões separadas: visualizar, baixar, enviar, excluir.
- Preview de mídia e download em `.zip` também disponíveis para
  visitantes (quando permitido).
- Upload de pasta inteira também disponível para visitantes.
- Limites configuráveis por compartilhamento (tamanho por arquivo, total,
  quantidade de arquivos).

### Usuários e administração
- Cadastro fechado: a primeira conta criada vira admin automaticamente;
  toda conta seguinte exige um link de convite gerado pelo admin.
- Cota de armazenamento configurável por usuário (ou herdada do padrão
  global).
- Painel de administração: gestão de convites, lista de usuários com uso
  de armazenamento, edição de cota, exclusão de conta (com limpeza
  completa de dados).
- Admin pode "ver arquivos" de qualquer usuário, sempre validado no
  servidor.

### Segurança
- Auditoria completa antes do release — ver [`SECURITY.md`](./SECURITY.md).
- Corrigido: possível "zip slip" via nome de pasta/arquivo malicioso no
  gerador de `.zip` (dupla camada de proteção: validação na criação +
  sanitização no momento de gerar o arquivo).

### Infraestrutura
- Deploy pensado para Termux (Android) via PM2, com Cloudflare Tunnel.
- Frontend em modo `standalone` do Next.js — permite compilar num
  computador e rodar no celular sem precisar do `node_modules` completo
  nem repetir o build no aparelho.
