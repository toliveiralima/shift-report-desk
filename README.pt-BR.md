<p align="center">
  <img src="./public/brand/simbolo-color.svg" alt="Símbolo oficial do Shift Report Desk" width="72" height="72" />
</p>

<h1 align="center">Shift Report Desk</h1>

<p align="center">
  <strong>Passagem de turno local-first, diário operacional, rastreamento de ocorrências/pendências e relatórios técnicos A4 para manutenção e operação industrial.</strong>
</p>

<p align="center">
  <a href="./README.md">English</a> ·
  <a href="./README.pt-BR.md">Português (Brasil)</a> ·
  <a href="./docs/ARCHITECTURE.md">Arquitetura</a> ·
  <a href="./docs/DEPLOYMENT-CLOUDFLARE-PAGES.md">Guia Cloudflare Pages</a> ·
  <a href="./ROADMAP.md">Roadmap</a>
</p>

> **Status de desenvolvimento (`4.4.0-rc.1`):** Versão candidata à homologação técnica preparada para validação em hardware físico e revisão final. Este repositório **não** está declarado como `v1.0` estável e mantém `"private": true` aguardando aprovação formal da licença pelo proprietário.

---

## Problema que o Aplicativo Resolve

Equipes de manutenção e operação industrial frequentemente dependem de cadernos físicos, planilhas desconexas ou mensagens soltas para repassar informações críticas entre turnos contínuos — especialmente em turnos noturnos que cruzam a meia-noite. Fatos relevantes se perdem, pendências são duplicadas sem histórico e técnicos gastam tempo adicional formatando fotos em relatórios legíveis.

O **Shift Report Desk** reúne diário cronológico de turno, fila de pendências transferíveis com ID estável, passagem revisada em 4 etapas e relatórios técnicos de campo em página única A4 em um **único aplicativo web local-first com suporte offline**, executando integralmente no navegador sem servidor obrigatório, sem telemetria e com portabilidade total dos dados.

---

## Funcionalidades Implementadas

### Operação e Passagem de Turno
- **Primeira execução explícita (`FirstRunChoice`):** com o banco local vazio, o operador escolhe entre **Começar com ambiente vazio** ou **Explorar demonstração** (sem inserção silenciosa de dados fictícios). Em *Configurações*, a ação **Remover apenas demo** exclui somente registros demo mantendo dados reais e sua integridade referencial.
- **Abertura de turno e virada de meia-noite (`AbrirTurnoView`):** modelos `Turno C (Manhã)`, `Turno A (Tarde)` e `Turno B (Noturno)`, fuso horário explícito (`America/Sao_Paulo`, `America/Manaus`, `UTC`), detecção automática de virada de meia-noite, rascunho local e retorno automático ao *Turno atual* após abrir.
- **Diário do turno atual (`TurnoAtualView`):** cabeçalho compacto com status do turno, indicador local/offline real, destaque de até 3 pendências urgentes/vencidas, barra única de captura rápida com proteção contra duplicidade acidental e ocorrências agrupadas por data real no fuso do turno.
- **Ocorrências cronológicas (`OcorrenciasView`):** fatos vinculados ao turno ativo, histórico completo de edições (`revisions`), filtros por categoria/busca e conversão direta em rascunho de relatório A4.
- **Fila de pendências transferíveis (`PendenciasView`, `PendenciaDetalheView`):** IDs únicos estáveis (`PEND-XXX`) mantidos entre turnos sem duplicação, transições explícitas (`open`, `transferred`, `done`, `archived`), trilha de auditoria (`auditTrail`), notas, visualização em Lista/Quadro e vínculo bidirecional com relatórios A4.
- **Passagem independente em 4 etapas (`PassagensView`):** separa responsabilidade de ponta a ponta: `draft` → `reviewed` → `delivered` (bloqueando o turno em `awaiting_receipt`) → `received` (declarado por operador distinto, gerando *snapshot* imutável).
- **Histórico pesquisável e exportação CSV (`HistoricoView`):** filtros cruzados, impressão e exportação CSV com BOM UTF-8 protegida contra injeção de fórmulas (`=`, `+`, `-`, `@`, `\t`, `\r`).

### Relatórios Técnicos de Campo A4 (`RelatoriosCampoView`)
- **Captura em 2 passos (`FieldCaptureView`):** fluxo objetivo (`1. Contexto e Ocorrência` e `2. Observações e Evidências`), campos opcionais/vínculos/GPS recolhidos em `<details>`, consentimento explícito de câmera e GPS, rascunho automático local e pares de fotos Antes/Depois.
- **Motor A4 estrito de 1 página (`FieldEditorView`, `src/lib/field/a4.ts`):** medição determinística em milímetros (`210mm × 297mm`, limite de 2 fotos na página principal) sem truncamento silencioso. Havendo excesso, a exportação principal é bloqueada com transparência e o operador pode mover excedentes de forma reversível para **Anexo PDF / Pacote `.ZIP`**.
- **Comparação de evidências e privacidade (`FieldEvidenceView`, `EvidenceZoomModal`):** comparação visual Antes/Depois, modal de ampliação acessível por teclado (`Escape` + retorno de foco), preservação do binário original (`SHA-256`) e remoção opcional de metadados EXIF nas cópias exportadas.
- **Modelos e exportação real PDF/ZIP:** modelos industriais prontos (`FieldTemplatesView`), geração de PDF real no navegador via `jsPDF` sob demanda e pacotes `.ZIP` verificáveis com `manifest.json` e `SHA256SUMS.txt`.

### Aparência, Idioma e Portabilidade
- **Temas (`Claro`, `Escuro` Preto Real e `Sistema`):** tema Claro neutro (`#F7F8FA` / `#FFFFFF`) e tema Escuro **Preto Real** (`#000000` / `#0A0A0A` / `#121212` / `#181818` / `#292929`) com azul royal (`#4169E1`) exclusivo para ações primárias, foco, links e seleções. Prévia e impressão A4 permanecem sempre em papel branco (`#FFFFFF`).
- **Idioma (`pt-BR` / `en`):** interface principal em português brasileiro com suporte parcial em inglês e sincronização de `<html lang>`. Registros criados pelo operador nunca são traduzidos automaticamente.
- **Segurança multiaba e backups robustos:** controle otimista por `revision` validado atomicamente em transações IndexedDB, sincronização local entre abas via `BroadcastChannel` (preservando rascunhos não salvos com aviso não destrutivo) e backup/restauração `.ZIP`/`.JSON` com descompactação PKZIP em *streaming* limitado, verificação CRC-32 e SHA-256, pré-visualização, opção *Mesclar*/*Substituir* e desfazer restauração.

> **Fora de escopo por projeto:** o Shift Report Desk **não** possui servidor/backend CMMS/ERP, autenticação em nuvem, assinatura digital certificada, sincronização remota, telemetria, cobrança ou recursos de IA. Não substitui procedimentos de segurança da planta, Permissões de Trabalho (PT) ou bloqueios LOTO.

---

## Capturas de Tela

Ainda não há capturas de tela versionadas no repositório. Imagens reais da aplicação compilada serão incluídas após a homologação visual e em dispositivos físicos.

---

## Stack Tecnológica

| Camada | Tecnologia |
| --- | --- |
| Interface | React 19 (`react`, `react-dom`) |
| Linguagem | TypeScript (`"strict": true`) |
| Build e Dev Server | Vite 8 (`@vitejs/plugin-react`) |
| Estilização | Tailwind CSS v4 (`@tailwindcss/vite`) |
| Ícones | `lucide-react` |
| Persistência Local | IndexedDB (`shift-record-db`), `localStorage`, `sessionStorage`, `BroadcastChannel` |
| Offline / PWA | Service Worker gerado no build (`dist/sw.js`) e `manifest.webmanifest` |
| Exportação de Documentos | `jspdf` (carregado sob demanda em `a4-*.js`), `jszip` (sob demanda) |
| Testes Automatizados | Node.js `tsx` (`tests/run-tests.ts`, 39 testes) |

---

## Arquitetura Local-First

O aplicativo roda 100% no navegador:

- **IndexedDB unificado (`shift-record-db`, versão `2`, `schemaVersion: 3`):**
  - Store `state` (`'primary'`): objeto `ShiftRecordDatabase` contendo turnos (`SHF-*`), ocorrências (`OCC-*`), pendências (`PEND-*`), passagens (`HND-*`), relatórios A4 (`FOR-*`), rascunhos, preferências e revisão monotônica (`revision`).
  - Store `blobs` (`id`): binários das evidências fotográficas armazenados separadamente do JSON, com proteção contra remoção de blobs compartilhados.
- **Concorrência otimista entre abas (`src/lib/storage.ts`):** gravações regulares validam `storedRev <= expectedRev` atomicamente na transação `readwrite` do IndexedDB e notificam outras abas via `BroadcastChannel`.
- **Code-splitting:** rotas e motores pesados (`RelatoriosCampoView`, `ConfiguracoesView`, `HistoricoView`, `export.ts` e `a4.ts`/`jsPDF`) são carregados sob demanda, mantendo o chunk inicial abaixo de `500 kB` (`498.65 kB` / `136.47 kB` gzip na `4.4.0-rc.1`).

Consulte [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) e [`docs/DESIGN-SYSTEM.md`](./docs/DESIGN-SYSTEM.md) para detalhes completos.

---

## Instalação e Execução Local

### Pré-requisitos
- **Node.js 22+** (verificado com Node `v22.24.0` e npm `10.9.9`)
- **Bun 1.x** (opcional, recomendado para instalação reproduzível com `bun.lock`)

### Instalar dependências

```bash
# Instalação reproduzível utilizando bun.lock
bun install --frozen-lockfile

# Ou utilizando npm
npm install
```

Não é necessária nenhuma configuração de `.env` nem chave de API.

### Comandos Disponíveis

| Comando | Ação |
| --- | --- |
| `npm run dev` | Inicia o servidor Vite na porta `3000` (`http://localhost:3000`) |
| `npm run lint` | Executa checagem estrita de tipos TypeScript (`tsc --noEmit`) |
| `npm run build` | Gera o build de produção em `dist/` com Service Worker e Manifesto PWA |
| `npm test` | Executa a suíte automatizada (`tsx tests/run-tests.ts` — 39 testes) |
| `npm run verify:production` | Executa `lint`, `build`, checagem de artefatos em `dist/` e `test` |
| `npm run preview` | Serve localmente o build `dist/` para validação de produção e modo offline |
| `npm run clean` | Remove artefatos gerados em `dist/` |

---

## Utilização Rápida

1. Execute `npm run dev` e acesse `http://localhost:3000` (ou `npm run build && npm run preview` para testar o Service Worker offline).
2. Na primeira execução, escolha **Começar com ambiente vazio** para iniciar uma base operacional limpa ou **Explorar demonstração** para navegar pelos exemplos rotulados.
3. Abra um turno, registre ocorrências cronológicas, acompanhe pendências entre turnos, conclua a passagem em 4 etapas ou gere relatórios técnicos em **Relatórios A4**.
4. Exporte backups periódicos (`.ZIP` com fotos + `SHA256SUMS.txt` ou `.JSON`) em **Configurações**.

---

## Testes e Validação

Execute o pipeline completo de verificação:

```bash
npm run verify:production
```

A suíte (`tests/run-tests.ts`, **39 testes**) cobre virada de meia-noite, fuso explícito, máquina de estados da passagem em 4 etapas, auditoria de edições, CSV seguro, migrações v1/v2→v3, descompactação PKZIP *streaming* limitada (CRC-32, sobreposição, criptografia, limites simétricos), concorrência multiaba (`revision`), início vazio e remoção seletiva de demo, motor A4 estrito de 1 página, runtime real do `dist/sw.js` offline em `node:vm`, integridade dos ativos oficiais da marca, contraste WCAG AA e paridade `pt-BR`/`en`.

Detalhes completos em [`docs/QA-REPORT.md`](./docs/QA-REPORT.md).

---

## Privacidade e Funcionamento Offline

- **100% Local-First:** todos os registros e fotos permanecem exclusivamente no IndexedDB do navegador, sem envio a servidores externos, telemetria ou rastreamento. Veja [`PRIVACY.md`](./PRIVACY.md).
- **PWA Offline:** o build de produção gera `dist/sw.js` com *precache* versionado (`25` ativos na `4.4.0-rc.1`), suportando recarga offline sem apagar o IndexedDB.
- **Segurança:** consulte [`SECURITY.md`](./SECURITY.md) para modelo de ameaças e divulgação responsável de vulnerabilidades.

---

## Roadmap

Consulte [`ROADMAP.md`](./ROADMAP.md) para os próximos marcos realistas após a `4.4.0-rc.1`.

---

## Contribuições

Sugestões, correções e relatos de bugs serão bem-vindos após a publicação do repositório. Consulte [`CONTRIBUTING.md`](./CONTRIBUTING.md) e [`CODE_OF_CONDUCT.md`](./CODE_OF_CONDUCT.md).

---

## Limitações Conhecidas

Resumo (detalhado em [`docs/KNOWN-ISSUES.md`](./docs/KNOWN-ISSUES.md)):
- Validação em dispositivos móveis reais (instalação PWA Android/iOS, câmera traseira, GPS em campo, leitores de tela nativos e impressão física A4) pendente de execução em hardware físico.
- 4 arquivos `.jpg` históricos de demonstração do pacote original *Field OnePage Report* não foram fornecidos; exibem placeholders acessíveis sem gerar erro HTTP 404 até a captura de fotos reais.
- O idioma inglês (`en`) cobre o shell principal, navegação, onboarding, alertas e configurações; alguns rótulos secundários internos do módulo Field permanecem em `pt-BR`.
- Licença do repositório ainda não aplicada definitivamente (`"private": true`).

---

## Status de Licenciamento

Nenhuma licença foi aplicada definitivamente ainda (`"private": true` em `package.json`, sem arquivo `LICENSE`). A **Apache License 2.0** foi avaliada como opção preferencial e verificada como compatível com todas as dependências em [`docs/LICENSING.md`](./docs/LICENSING.md), aguardando aprovação explícita do proprietário (`toliveiralima`).

---

## Autoria

Desenvolvido por **Thiago Oliveira Lima** — desenvolvedor independente com experiência em manutenção industrial e desenvolvimento de soluções open source.

- GitHub: [github.com/toliveiralima](https://github.com/toliveiralima)
- Portfólio: [toliveiralima.pages.dev](https://toliveiralima.pages.dev/)
- Contato: `toliveiralima.dev@outlook.com`
