# Shift Report Desk — Documentação Técnica de Handoff (Unificação Shift Record + Field OnePage Report)

Este documento consolida a arquitetura unificada implementada neste workspace (`schemaVersion: 3`, IndexedDB unificado `shift-record-db` com store `blobs`), a paleta **Preto Real (`#000000`) / Cinza Neutro** no modo escuro + tema Claro neutro, a integração completa dos **27 arquivos originais** do **Field OnePage Report** sem criar aplicação paralela, limites de segurança, verificações realmente executadas e limitações reais conhecidas (sem publicação, sem API paga e preservando os projetos originais).

> **Licença:** Não definida. O arquivo `package.json` mantém `"private": true` e não há arquivo `LICENSE`. A escolha de licença permanece pendente de decisão do responsável antes de qualquer publicação.

---

## 1. Propósito, Marca e Integração Concluída

- **Marca aplicada nesta cópia:** **Shift Report Desk** (somente nesta cópia em `metadata.json`, `index.html`, `src/lib/i18n.ts`, `src/lib/pwaRules.ts`, `vite.config.ts` e `src/components/AppShell.tsx`, com cor primária azul royal `#4169E1` e contraste WCAG AA em Claro, Escuro e Sistema). Os projetos externos originais *Shift Record*, *Field OnePage Report*, *Procedure Library* e *Opportunity Planbook* não foram alterados.
- **Checkpoints Git locais preservados:**
  - `9df722a` — *baseline* inicial do *Shift Record* antes da Fase 1.
  - `a4056ee` — Fase 1 concluída antes do redesign *True Black* e UX compacta.
  - `07546fc` — *checkpoint* pré-integração da Fase 2 (*Field OnePage Report*).
  - `09103ae` — Fase 2 concluída (*Field OnePage Report* integrado, 29/29 testes).
  - `a25b8ef` — Fase 3 concluída (ativos oficiais de marca, seção *Sobre* e UX, 30/30 testes).
  - `68ef4df` — V4.0 concluída (tokens V4, autoria sem `toliveiralima.dev`, anti-duplicidade na entrada rápida, `RelatoriosCampoView` *lazy*, docs V4, 31/31 testes).
  - `a7ed4ca` — V4.1 concluída (`jsPDF`/`a4.ts` separado em chunk *lazy*, bundle `514.20 kB`, SW `22/22`, 31/31 testes).
  - `45ee0db` — V4.2 (`4.2.0-rc.1`) concluída (`strict: true`, `dist/assets/aistudio/` removido, `HistoricoView`/`ConfiguracoesView` *lazy*, bundle `478.92 kB`, SW `25/25`, 33/33 testes).
  - `091a8b2` — V4.3 (`4.3.0-rc.1`) concluída (`inspectRawZipEntries()`, limites simétricos, remoção de 5 deps inativas, eliminação de 404 dos JPGs ausentes, 34/34 testes).
  - **`34eaef9` → `3ff677f` → `5175f6a` → `13daaaa` → `86056d6` → `e8a8c63` → `912407e` — V4.4 (`4.4.0-rc.1`, baseline atual de handoff):**
    - **P01 (`34eaef9`):** descompactação PKZIP *streaming* limitada (`extractBoundedRawZipEntry` via `DecompressionStream('deflate-raw')`), bloqueio de sobreposição, criptografia, métodos não suportados e verificação CRC-32 por entrada.
    - **P02 (`3ff677f`, `912407e`):** revisão monotônica (`revision`) validada atomicamente em transação IndexedDB + sincronização multiaba via `BroadcastChannel` com proteção não destrutiva de rascunhos locais.
    - **P03–P04 (`5175f6a`, `13daaaa`, `912407e`):** escolha explícita de primeira execução (`FirstRunChoice`: *Começar com ambiente vazio* vs. *Explorar demonstração*), remoção seletiva (*Remover apenas demo*) preservando registros operacionais reais e integridade referencial, CTAs de estado vazio, dicas em botões desabilitados e retorno automático ao *Turno atual* ao abrir turno.
    - **P05–P07 (`86056d6`, `e8a8c63`):** auditoria de identidade/paleta (*True Black* `#000000`, azul royal `#4169E1`, autoria `Thiago Oliveira Lima`, zero Orbit), expansão i18n `pt-BR`/`en` com sincronização `<html lang>` sem traduzir dados do usuário, pacote renomeado para `shift-report-desk@4.4.0-rc.1`, limpeza de `ObjectURL` auditada e bundle inicial mantido abaixo de `500 kB`.
    - **P08 (`912407e`):** homologação técnica completa (`39/39` testes, `80/80` cenários responsivos, 9 fluxos E2E incluindo multiaba e recarga offline em Chromium headless com `0` erros e `0` HTTP 404).
- **Preparação para Publicação no GitHub (`Protocolo V1.0` sobre `4.4.0-rc.1`, sem publicação automática):**
  - Documentação internacional e governança: `README.md` (EN), `README.pt-BR.md` (PT-BR), `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, `PRIVACY.md`, `ROADMAP.md`, `docs/LICENSING.md` (auditoria Apache-2.0 compatível com 15 deps diretas / 90 transitivas, licença pendente de aprovação) e `docs/DEPLOYMENT-CLOUDFLARE-PAGES.md`.
  - Automação gratuita GitHub: `.github/workflows/ci.yml` (`bun install --frozen-lockfile`, Node 22, `lint`, `build`, checagem de integridade de `dist/` + teto `< 500 kB` + isolamento `jsPDF`, `npm test`), `.github/dependabot.yml` (`npm` + `github-actions`), `.github/ISSUE_TEMPLATE/{bug_report.yml,feature_request.yml,config.yml}` e `.github/PULL_REQUEST_TEMPLATE.md`.
  - Higiene pré-publicação: `.gitignore` bloqueia `.aistudio/`, `public/assets/aistudio/`, `design/`, `metadata.json`, backups locais e temporários; `.env.example` limpo sem variáveis fictícias de API; teste #33 em `tests/run-tests.ts` ajustado para passar em runners limpos de CI sem `public/assets/aistudio/` mantendo proibição estrita de `dist/assets/aistudio/`.
- **Continuidade no Antigravity & Publicação Manual no GitHub (`4.4.0-rc.1`):**
  1. Em ambiente local limpo (ou após clonar), rodar `bun install --frozen-lockfile && npm run verify:production` (esperado: `0` erros TS `strict`, build `< 500 kB` com `0` avisos, `39/39` testes aprovados).
  2. Garantir antes do primeiro `git push` para `https://github.com/toliveiralima/shift-report-desk` que `public/assets/aistudio/`, `design/`, `.aistudio/` e `metadata.json` **não** estejam rastreados no Git (`git status --ignored` / `git ls-files`).
  3. Rodar `npm run preview` (ou servidor estático estrito em `dist/`) para homologação em dispositivos físicos (instalação PWA Android/iOS, câmera traseira + GPS em campo, leitores de tela NVDA/VoiceOver/TalkBack, impressão física A4 e navegadores Firefox/Safari) e capturar screenshots reais.
  4. Aprovar e adicionar `LICENSE` (Apache-2.0 recomendada em `docs/LICENSING.md`) e decidir sobre eventual inclusão dos 4 JPGs históricos originais em `src/assets/images/` antes de criar a primeira tag/release ou conectar ao Cloudflare Pages.
- **Propósito unificado:** Diário operacional **local-first** em português (`pt-BR`, com suporte parcial a `en`) reunindo turnos contínuos (incluindo noturnos que cruzam meia-noite e fuso horário explícito), ocorrências cronológicas com histórico de revisões, fila de pendências transferíveis com ID estável, passagem revisada em 4 etapas **e** captura/edição/exportação de **Relatórios Técnicos de Campo A4 (1 página exata)** com evidências fotográficas antes/depois, consentimento explícito de câmera/GPS e pacotes `.ZIP` auditáveis por `SHA256SUMS.txt`.
- **Auditoria da integração do Field OnePage Report (`12/12` módulos integrados via `src/lib/fieldIntegration.ts`):**
  - Todos os **27 arquivos originais** fornecidos nos três pacotes de texto (`/public/assets/aistudio/field-original-*.txt`) foram auditados e incorporados dentro do shell único (`AppShell`) e do banco unificado (`shift-record-db`):
    - **Motor e persistência:** `src/lib/field/a4.ts`, `src/lib/field/export.ts` (`jsPDF` + `JSZip`), `src/lib/field/crypto.ts` (Web Crypto SHA-256), `src/lib/field/db.ts` (adaptador + migração idempotente de bases legadas Field), `src/lib/field/filters.ts`, `src/lib/field/templates.ts`, `src/lib/field/a11y.ts`.
    - **Componentes e telas adaptadas ao tema True Black:** `src/components/field/EvidenceImage.tsx`, `src/components/field/FieldStatusBadge.tsx`, `src/views/RelatoriosCampoView.tsx`, `src/views/field/FieldRecordsView.tsx`, `src/views/field/FieldCaptureView.tsx`, `src/views/field/FieldEditorView.tsx`, `src/views/field/FieldEvidenceView.tsx`, `src/views/field/FieldTemplatesView.tsx`.
    - **Vínculos bidirecionais sem duplicação:** `Ocorrência -> Gerar A4 / Abrir A4`, `Pendência -> Abrir A4`, `Relatório A4 -> Gerar Pendência no turno atual`, preservando IDs estáveis (`SHF-*`, `OCC-*`, `PEND-*`, `HND-*`, `FOR-*`, `EV-*`) sem confundir ocorrência com pendência nem sobrescrever passagem imutável.
- **Escopo e dados:**
  - Execução 100% no navegador (`SPA` client-side + IndexedDB), sem servidor remoto, sem chaves pagas e sem serviços externos.
  - Registros demo fictícios rotulados explicitamente como demo em `src/data/seed.ts` e `src/lib/field/db.ts` (`FOR-2026-0142`, `FOR-2026-0141`, `FOR-2026-0140` e rascunho demo), sem dados pessoais reais do proprietário.
  - **Fora do escopo do sistema:** substituir procedimentos de segurança, alarmes industriais, Permissões de Trabalho (PT), bloqueios LOTO ou atuar como CMMS.

---

## 2. Arquitetura Real e Dependências

### Camadas
1. **Orquestração e Deep-Linking (`src/App.tsx`):**
   - Hidrata `ShiftRecordDatabase` via `loadDatabase()`, reage em tempo real a gravações no IndexedDB via `subscribeDatabaseUpdates` e mantém estado de restauração reversível (`preRestoreDb` + snapshot de blobs).
   - Conecta rotas cruzadas via `fieldRouteTarget` entre `OcorrenciasView`, `PendenciaDetalheView` e `RelatoriosCampoView` sem criar segunda árvore de navegação ou segundo banco.
   - Protege formulários sujos (`isDirty`) com `ConfirmModal` e `beforeunload`.
2. **Domínio Shift Record + Unificação (`src/lib/domain.ts`, `src/lib/date.ts`, `src/lib/viewHelpers.ts`):**
   - Funções puras e imutáveis sem DOM testáveis via Node/tsx: geração de IDs `FOR-*`, conversão bidirecional (`buildFieldRecordDraftFromOccurrence`, `buildFieldRecordDraftFromPending`, `createPendingFromFieldRecordInDb`), mesclagem segura (`mergeShiftRecordDatabases`) respeitando invariante de turno ativo único, validação estrita e migrações v1/v2→v3.
3. **Motor Field OnePage A4 (`src/lib/field/*`):**
   - `a4.ts`: medição determinística de altura em milímetros (`A4_GEOMETRY`, 210mm × 297mm, máximo de 2 fotos por página A4, `sectionBreakdown`), bloqueando exportação principal em qualquer excesso sem truncamento silencioso e oferecendo ação reversível **"Mover excedente para Anexo PDF/ZIP"** + **"Desfazer"**.
   - `export.ts`: exporta PDF A4 real de 1 página via `jsPDF`, anexo PDF separado para itens excedentes, pacote `.ZIP` via `JSZip` contendo PDF principal + anexo + fotos originais + `manifest.json` + `SHA256SUMS.txt`, e backup completo `.ZIP` unificado.
   - `db.ts`: migração idempotente única de dados legados do IndexedDB antigo do Field (se existente no navegador), CRUD de `fieldRecords`, rascunhos offline, lixeira de mídias segura (nunca apaga blobs compartilhados por outros registros/duplicatas) e consentimento explícito de câmera/GPS antes de capturar localização/imagem.
4. **Persistência (`src/lib/storage.ts`):**
   - Banco único `shift-record-db` (`SHIFT_DB_VERSION = 2`) com duas object stores:
     - `state` (chave `'primary'`): objeto `ShiftRecordDatabase` (`schemaVersion: 3`).
     - `blobs` (chave `id`): binários de evidências fotográficas referenciados por `blobKey`, evitando inflar o JSON de estado principal.
5. **Interface e Design System (`src/index.css`, `src/components/*`, `src/views/*`):**
   - Tema Claro neutro (`#F4F5F7` / `#FFFFFF`) e Tema Escuro **Preto Real neutro** (`--sr-bg: #000000`, `--sr-nav-bg: #0A0A0A`, `--sr-surface: #121212`, `--sr-surface-subtle/--sr-input-bg: #181818`, `--sr-border: #303030`, `--sr-text: #F5F5F5`, `--sr-text-muted: #B3B3B3`) sem qualquer matiz azulado/navy em superfícies ou estados *hover*.
   - Azul royal `#4169E1` restrito a CTAs primários, anéis de foco visível, links e indicador de navegação ativa.
   - Folha A4 (`.sr-a4-paper, .a4-sheet`) e `@media print` permanecem sempre papel branco `#FFFFFF` e texto `#0F172A` mesmo no modo escuro.
   - Strings QA de desenvolvimento ficam protegidas atrás de `import.meta.env.DEV` e ausentes do bundle de produção.

### Dependências (`package.json` — V4.3)
- **Em uso ativo pela aplicação:** `react`, `react-dom`, `lucide-react`, `jspdf`, `jszip`, `@tailwindcss/vite`, `@vitejs/plugin-react`, `tailwindcss`, `vite`, `typescript`, `tsx`, `@types/react`, `@types/react-dom`, `@types/node`, `esbuild`.
- **Removidas na V4.3 (inativas do template, zero uso no código):** `@google/genai`, `express`, `dotenv`, `autoprefixer`, `@types/express`. Lockfile `bun.lock` sincronizado e validado via `bun install --frozen-lockfile`.

---

## 3. Comandos Verificados

| Script / Comando | Ferramenta subjacente | Finalidade |
| --- | --- | --- |
| `npm install` | npm | Instala dependências declaradas em `package.json` |
| `npm run dev` | `vite --port=3000 --host=0.0.0.0` | Servidor local de desenvolvimento na porta `3000` |
| `npm test` | `tsx tests/run-tests.ts` | Executa toda a suíte unificada de domínio, A4, PDF/ZIP, segurança, migrações e SW |
| `npm run lint` | `tsc --noEmit` | Checagem estrita de tipos TypeScript em `src/` e `tests/` |
| `npm run build` | `NODE_ENV=production vite build` | Build de produção em `dist/` com PWA (`manifest.webmanifest` + `sw.js`) |
| `npm run verify:production` | `lint` + `build` + checagem de saída + `test` | Pipeline completo de validação de produção |
| `npm run preview` | `vite preview` | Pré-visualização local da pasta `dist/` |
| `npm run clean` | `rm -rf dist server.js` | Limpeza de artefatos gerados |

---

## 4. Armazenamento, PWA Offline e Backup/Restauração Unificados

### Chaves locais no navegador
1. **IndexedDB (`shift-record-db`, `SHIFT_DB_VERSION = 2`):**
   - `state['primary']`: `ShiftRecordDatabase` (`schemaVersion: 3`, contendo `shifts`, `occurrences`, `pendingItems`, `handovers`, `fieldRecords`, `fieldTemplates`, `interventions`, `evidences`, `reports`, `settings`, `drafts`).
   - `blobs[blobKey]`: blobs de fotografias de evidências em campo (`before` / `after` / `reference` / `overflow_detail`).
2. **`localStorage` (`shift-record-theme`):** persiste `'light' | 'dark' | 'system'` para aplicação imediata em `index.html` antes da primeira pintura (sem flash).
3. **`sessionStorage` (`sr_ui_filters_v1`):** persiste filtros de busca e modo de visualização entre abas.

### Service Worker Offline (`vite.config.ts`, `src/lib/swTemplate.ts`, `src/lib/pwaRules.ts`)
- Gerado **somente no build de produção** (`apply: 'build'`).
- Precache versionado por hash SHA-256 (`shift-record-shell-v2-<hash12>`), cobrindo `index.html`, `manifest.webmanifest` e os chunks reais em `dist/assets/**/*` (excluindo expressamente `assets/aistudio/`, `sw.js`, `.map` e dotfiles).
- Estratégia estrita de mesma origem (`GET`), nunca cacheando `/api/*`, `/private/*`, `/uploads/*`, `/photos/*`, `/media/*` ou domínios externos, nunca apagando IndexedDB e nunca forçando `skipWaiting()` em cima de formulários sujos.

### Importação, Preview, Mesclagem, Reversão e Segurança (`ConfiguracoesView` + `domain.ts`)
- **Exportação:**
  - **Backup JSON** (`schemaVersion: 3` com `shifts`, `occurrences`, `pendingItems`, `handovers` e metadados de `fieldRecords` sem embutir binários grandes).
  - **Backup Completo `.ZIP`**: reúne `backup.json` + todas as imagens da store `blobs` + `manifest.json` + `SHA256SUMS.txt`.
  - **CSV** operacional com BOM UTF-8, fuso explícito e proteção contra injeção de fórmulas (`=`, `+`, `-`, `@`, `\t`, `\r`).
- **Importação (`.zip` ou `.json` até `5 MB` / validação de profundidade <= 24 / defesa contra `__proto__`/`constructor`/`prototype`):**
  - Reconhece pacotes legados de **Shift Record (`v1`, `v2`, `v3`)** e **Field OnePage Report (`.json` ou `.zip` com manifesto/blobs)**.
  - Exibe **modal de pré-visualização com contagem de itens, verificação SHA-256 quando presente, deduplicação por ID e alertas explícitos de conflito** (ex.: arquivo contém turno `open`/`awaiting_receipt` enquanto já existe turno aberto local). Nunca sobrescreve automaticamente.
  - Oferece escolha explícita entre **"Mesclar novos (preserva atuais)"** e **"Substituir tudo"**, além de guarda contra blobs órfãos e botão **"Desfazer restauração"** restaurando estado + blobs anteriores.

---

## 5. Resultados Exatos Executados na Versão Atual (`4.4.0-rc.1`)

### Verificações Automatizadas CLI (`npm run verify:production`)
- `npm run lint` (`tsc --noEmit`, `"strict": true`): **0 erros**.
- `npm run build` (`NODE_ENV=production vite build`, `vite v8.4.4`): **sucesso em `898ms`, `0` avisos**:
  - `dist/index.html`: `2.59 kB` (`1.09 kB` gzip)
  - `dist/assets/index-Dbw2VuMq.css`: `45.44 kB` (`9.24 kB` gzip)
  - `dist/assets/index-Cw40uzsx.js`: **`498.65 kB` (`136.47 kB` gzip)** (`jsPDF? false`, **< 500 kB**)
  - Chunks *lazy*: `upload` (`0.56 kB`), `HistoricoView` (`12.17 kB`), `ConfiguracoesView` (`26.59 kB`), `export` (`32.98 kB`), `RelatoriosCampoView` (`96.01 kB`), `jszip.min` (`95.86 kB`), `a4`/`jsPDF` (`404.36 kB`), além de `purify.es` (`32.39 kB`), `index.es` (`160.42 kB`) e `html2canvas` (`198.81 kB`).
  - `dist/manifest.webmanifest` e `dist/sw.js` (**`25/25`** ativos em *precache*, zero `assets/aistudio/`) emitidos e validados.
- `npm test` (`tsx tests/run-tests.ts`): **39/39 testes aprovados**:
  - 1–21: suíte de *Shift Record*, virada de meia-noite, fuso explícito, máquina de estados em 4 etapas, CSV seguro, segurança JSON, `QuotaExceededError` e runtime real do `dist/sw.js` em `node:vm`.
  - 22–31: integração `12/12` do Field, tokens CSS *True Black*, contraste WCAG AA, motor A4 estrito de 1 página, `.ZIP`/`SHA256SUMS.txt`, vínculos bidirecionais, ativos oficiais da marca (SHA-256 + IHDR) e higiene de autoria sem Orbit.
  - 32–34: regressões de segurança V4.2/V4.3 (profundidade JSON, *path traversal*, inspeção binária PKZIP, limites simétricos, higiene `dist/`, isolamento `jsPDF`).
  - 35–39: suíte V4.4 — descompactação PKZIP *streaming* limitada + sobreposição/criptografia/método/CRC-32, concorrência otimista multiaba (`revision` preservada em `migrateDatabaseToCurrent()`), início vazio + remoção seletiva de demo com integridade referencial e paridade de dicionário `pt-BR`/`en`.

### Verificação Real em Navegador Chromium Headless (`dist/` via HTTP estrito `127.0.0.1:0`)
- **Erros de console, exceções e rede:** `consoleErrors: 0`, `pageErrors: 0`, `failedRequests: 0`, `404: 0`.
- **RGB computado no DOM em execução:**
  - **Modo Claro:** `body = rgb(247, 248, 250)`.
  - **Modo Escuro (Preto Real):** `body = rgb(0, 0, 0)` (persistido após `reload()`).
  - **Folha A4 durante o modo Escuro (`.a4-sheet`):** fundo `rgb(255, 255, 255)`.
- **Fluxos E2E validados no navegador (9/9):**
  1. Primeira execução **Começar com ambiente vazio** → persiste após `reload()` → abre turno real e retorna ao `Turno atual`.
  2. Primeira execução **Explorar demonstração** → carrega `Turno B (Noturno)`, `PEND-104` e `Relatórios A4 3`.
  3. **Múltiplas abas (`BroadcastChannel`)** → Aba 2 sincroniza automaticamente nova ocorrência criada na Aba 1; com rascunho digitado na Aba 2, preserva o texto e exibe *"Carregar versão mais recente"*.
  4. **Remover apenas demo** → remove `PEND-104`/demo preservando ocorrências reais e mantendo integridade após `reload()`.
  5. **Restaurar demo + troca de idioma `pt-BR` ↔ `en`** → sincroniza `<html lang>` sem traduzir registros operacionais.
  6. **Modo Escuro *True Black* + nota em `PEND-104` + papel A4 branco** → persistência confirmada após `reload()`.
  7. **Passagens em 4 etapas** (`draft` → `reviewed` → `delivered` → `received` por operadora distinta `Carla Nogueira`).
  8. **Service Worker (`25/25`) + recarga offline real** (`Network.emulateNetworkConditions({ offline: true })`).
  9. **Acessibilidade por teclado** (`Tab` no skip link + `Escape` fechando gaveta móvel `390×844` e modais).
- **Matriz responsiva (`80/80` cenários aprovados, `0` falhas):** `8` rotas (`Turno atual`, `Passagens`, `Ocorrências`, `Pendências`, `Relatórios A4`, `Editor A4`, `Histórico`, `Configurações`) × `2` temas (`Escuro`, `Claro`) × `5` larguras (`320`, `390`, `768`, `1024`, `1440`) com `scrollWidth <= innerWidth`.

---

## 6. Limitações Reais Conhecidas e Próximos Passos (Antigravity)

1. **Imagens demo locais do Field (`src/assets/images/*.jpg`):** os 4 arquivos JPG originais referenciados pelos dados de demonstração não estavam presentes nos pacotes anexados; nenhuma imagem falsa foi inventada. O componente `EvidenceImage` exibe placeholder acessível e a flag `__HAS_FIELD_DEMO_IMAGES__` evita requisições HTTP 404 até que fotos reais sejam anexadas ou os arquivos originais fornecidos.
2. **Instalação PWA nativa e sensores físicos:** manifesto (`192×192` e `512×512`, `purpose: "any"`), Service Worker (`25/25`) e recarga offline foram validados em Chromium headless, mas instalação nativa Android/iOS (`beforeinstallprompt` / Adicionar à Tela de Início), câmera traseira e GPS em campo exigem teste em aparelho físico no Antigravity.
3. **Cobertura externa de navegadores, impressão e tecnologia assistiva:** Firefox, Safari/WebKit físico, impressão física A4 em impressora real e leitores de tela externos (NVDA, VoiceOver, TalkBack) permanecem recomendados para homologação final.
4. **Licença do projeto:** `package.json` mantém `"private": true` e não há arquivo `LICENSE`; aguarda decisão do proprietário antes de qualquer publicação.

---

## 7. Fase 3 — Refinamento UX, Marca Aprovada e Autoria (Verificado)

### Mudanças Implementadas
1. **Ativos Oficiais da Marca (`public/brand/` + PWA):**
   - Extraídos e verificados os 8 arquivos oficiais da marca (**Opção A**): `simbolo-color.svg`, `simbolo-white.svg`, `simbolo-mono.svg`, `favicon.svg`, `icone-app.svg`, `icone-app-192.png` (SHA-256 `6726dedc...19ec1`, `192×192`), `icone-app-512.png` (SHA-256 `e8b04039...862c45`, `512×512`) e `favicon-32.png` (SHA-256 `3d361b19...88c5`, `32×32`), além dos wordmarks de autor `public/brand/developer/toliveiralima-wordmark-dark.svg` e `toliveiralima-wordmark-light.svg` (`568×89`).
   - `index.html`, `manifest.webmanifest` (com `purpose: "any"`, sem `maskable`) e `dist/sw.js` (`PRECACHE_URLS` incluindo `/brand/*`) atualizados; `simbolo-color.svg` exibido no shell, cabeçalho móvel, drawer, seção *Sobre* e cabeçalho discreto da folha A4 (`.a4-sheet`).
2. **Experiência Operacional e Acessibilidade WCAG 2.2 AA (`docs/UX-BENCHMARK.md`):**
   - `TurnoAtualView`: cabeçalho compacto com indicador de armazenamento local/SW, destaque para até **3 pendências urgentes** com botão para a fila completa e hierarquia de CTA primário único em turno ativo.
   - `FieldCaptureView`: simplificado de 4 etapas para **2 passos essenciais** (`1. Contexto e Ocorrência`, `2. Observações e Evidências`), com detalhes opcionais/vínculos/GPS recolhidos em `<details>` controlados via `open` + `onToggle` (abertos automaticamente quando vinculados de Ocorrência/Pendência/GPS).
   - `EvidenceZoomModal` + `FieldEvidenceView`: ampliação modal de fotografias em captura e inspeção Antes/Depois com `Tab` *trap*, fechamento por `Escape` e restauração de foco ao botão acionador (sem botões aninhados).
   - Remoção completa de rótulos internos de fase/MVP/roadmap da interface de produção mantendo compatibilidade com arquivos de backup legados.
3. **Cartão Dedicado "Sobre" (`ConfiguracoesView`):**
   - Exibe versão real vinda de `package.json` (`__APP_VERSION__`), crédito a **Thiago Oliveira Lima — desenvolvedor independente com experiência em manutenção industrial**, links para GitHub, Portfólio e `mailto:toliveiralima.dev@outlook.com`, e *wordmark* `toliveiralima-wordmark-dark.svg` / `toliveiralima-wordmark-light.svg` alternado dinamicamente conforme tema resolvido (`Claro`, `Escuro` ou `Sistema`).

### Resultados Reais Executados na Fase 3
- `npm run build` (`vite v8.4.4`, `NODE_ENV=production`): **sucesso em `1.22s`** (`dist/sw.js`, `dist/manifest.webmanifest`, chunks e todos os 10 arquivos em `dist/brand/`).
- `npm run lint` (`tsc --noEmit`): **0 erros**.
- `npm test` (`tsx tests/run-tests.ts`): **30/30 testes aprovados** (incluindo verificação de hashes SHA-256 e dimensões IHDR dos PNGs oficiais, `purpose: "any"`, inclusão de `/brand/*` no `dist/sw.js` e ausência de strings internas de fase/MVP/QA no bundle `dist/assets/*.js`).
- **E2E Chromium Headless contra `dist/` (`127.0.0.1:0`):**
  - `CONSOLE_ERRORS: 0`, `PAGE_ERRORS: 0`, `FAILED_REQUESTS: 0`.
  - Service Worker ativo com **10/10** arquivos `/brand/*` presentes no `CacheStorage` e recarga completa em modo offline (`setOffline(true)`) bem-sucedida.
  - Cores reais computadas: Claro `body = rgb(244, 245, 247)` + `toliveiralima-wordmark-light.svg` (`568×89`); Escuro `body = rgb(0, 0, 0)`, `.sr-card = rgb(18, 18, 18)` + `toliveiralima-wordmark-dark.svg` (`568×89`); folha `.a4-sheet = rgb(255, 255, 255)` com `simbolo-color.svg` carregado.
  - Fluxo completo em 2 passos, toggle `<details>`, upload de PNG sintético, modal de zoom + `Escape` restaurando foco, exportação PDF real (`relatorio-FOR-2026-0143.pdf`), zoom na aba Evidências e matriz responsiva em `320`, `390`, `768`, `1024` e `1440px` com `scrollWidth <= innerWidth` aprovados.

