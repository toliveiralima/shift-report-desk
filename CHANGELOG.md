# Changelog — Shift Report Desk

Todas as mudanças relevantes deste repositório são documentadas em ordem cronológica reversa, baseadas exclusivamente nos commits e resultados verificados.

## [Unreleased] — Preparação do Repositório GitHub (Protocolo V1.0)

### Documentação Internacional e Governança Open Source
- **READMEs bilíngues:** reescrito `README.md` em inglês profissional internacional e criado `README.pt-BR.md` em português brasileiro com símbolo oficial (`public/brand/simbolo-color.svg`), problema resolvido, funcionalidades reais, arquitetura local-first, instalação/build/testes, privacidade, offline, roadmap, limitações e autoria separada da marca do produto (sem screenshots fictícios ou badges de CI não executados).
- **Políticas e governança:** criados `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md` (Contributor Covenant v2.1), `SECURITY.md`, `PRIVACY.md` e `ROADMAP.md`.
- **Licenciamento e distribuição futura:** criados `docs/LICENSING.md` (auditoria completa de compatibilidade da **Apache License 2.0** sobre todas as 15 dependências diretas e 90 transitivas, preservando `"private": true` sem aplicar `LICENSE` sem aprovação do proprietário) e `docs/DEPLOYMENT-CLOUDFLARE-PAGES.md` (guia estático gratuito com recomendações de cabeçalhos e Service Worker).

### Automação, Templates e Higiene GitHub
- **GitHub Actions & Dependabot:** criados `.github/workflows/ci.yml` (`ubuntu-latest`, `bun install --frozen-lockfile`, Node 22, `tsc --noEmit`, `vite build`, verificação de integridade de `dist/` + limite `< 500 kB` + isolamento `jsPDF` + `npm test`, `permissions: contents: read`) e `.github/dependabot.yml` (`npm` e `github-actions`).
- **Templates:** criados `.github/ISSUE_TEMPLATE/bug_report.yml`, `feature_request.yml`, `config.yml` e `.github/PULL_REQUEST_TEMPLATE.md`.
- **Segurança e higiene do repositório:** `.gitignore` reforçado para excluir `.aistudio/`, `public/assets/aistudio/`, `design/`, `metadata.json`, backups locais e temporários; `.env.example` limpo (removidos placeholders inativos `GEMINI_API_KEY` e `APP_URL`); teste #33 em `tests/run-tests.ts` tornado portável para runners de CI sem exigir a pasta interna `public/assets/aistudio/` (mantendo a proibição estrita de `dist/assets/aistudio/`).

---

## [4.4.0-rc.1] — Refinamento Final e Handoff Técnico (V4.4)

### Segurança e Integridade PKZIP (P01 — `34eaef9`)
- **Descompactação *streaming* com teto real em memória (`src/lib/field/export.ts`):** criado `extractBoundedRawZipEntry()` usando `DecompressionStream('deflate-raw')` (para método `DEFLATE` `8`) e cópia direta limitada (para método `STORE` `0`), abortando imediatamente se a saída descomprimida real exceder o limite por entrada ou o limite acumulado (`200 MB`) — mesmo quando os cabeçalhos PKZIP falsificarem o tamanho declarado.
- **Validações estruturais ampliadas:** rejeita entradas criptografadas (`flags & 0x01`), métodos de compressão fora de `STORE`/`DEFLATE`, sobreposição de intervalos de dados compactados no arquivo, divergência entre tamanho real extraído e cabeçalho, e incompatibilidade de **CRC-32** por entrada.

### Persistência e Concorrência entre Múltiplas Abas (P02 — `3ff677f`, `912407e`)
- **Controle otimista de concorrência (`src/lib/storage.ts`, `src/lib/domain.ts`, `src/lib/field/db.ts`, `src/App.tsx`):** adicionado campo `revision` monotônico em `ShiftRecordDatabase` (preservado integralmente em `migrateDatabaseToCurrent()`), verificado atomicamente dentro da transação IndexedDB (`readwrite`) antes de gravar, abortando com `StorageConflictError` caso outra aba tenha salvo uma revisão superior.
- **Sincronização local em tempo real via `BroadcastChannel`:** abas sem rascunho aberto atualizam automaticamente ao detectar gravação de outra aba; abas com formulário em edição (`isDirty`) preservam integralmente o rascunho local e exibem barra acessível com botão **"Carregar versão mais recente"**.

### Primeira Experiência, UX e Internacionalização (P03, P04, P06 — `5175f6a`, `13daaaa`, `86056d6`, `912407e`)
- **Escolha explícita na primeira execução (`src/components/FirstRunChoice.tsx`):** em armazenamento vazio, o aplicativo nunca injeta dados fictícios silenciosamente; oferece **"Começar com ambiente vazio"** ou **"Explorar demonstração"**, persistindo a decisão (`onboardingChoice`).
- **Remoção seletiva de dados demo (`removeDemoDataOnly` em `src/lib/domain.ts`):** em *Configurações*, **"Remover apenas demo"** apaga apenas registros `isDemo: true`, preservando registros operacionais reais e mantendo automaticamente qualquer turno que contenha ocorrências/pendências reais para garantir integridade referencial após recarga.
- **Estados vazios, navegação e i18n (`pt-BR` / `en`):** CTAs diretos em telas vazias (`PendenciasView`, `OcorrenciasView`, `HistoricoView`), dicas em botões desabilitados, retorno automático ao *Turno atual* após abrir um novo turno, dicionário `UI_TEXT` paritário entre `pt-BR` e `en` e sincronização automática de `document.documentElement.lang` sem traduzir textos registrados pelo operador.

### Higiene, Identidade e Homologação Técnica (P05, P07, P08 — `e8a8c63`, `912407e`)
- **`package.json`:** renomeado de `"react-example"` para **`"shift-report-desk"`** e atualizado para **`"4.4.0-rc.1"`** (mantendo `"private": true` e licença pendente).
- **Verificação:** `npm run verify:production` aprovado (`tsc --noEmit` `strict: true` `0` erros, `vite build` em **`898ms`** com **`0` avisos**, **`39/39` testes automatizados aprovados**); chunk inicial **`dist/assets/index-Cw40uzsx.js` em `498.65 kB` (`136.47 kB` gzip)** (`< 500 kB`, sem `jsPDF`); Service Worker **`25/25`** ativos em cache sem `assets/aistudio/`.
- **Chromium Headless (P08):** todos os **9 fluxos E2E** (início vazio + persistência + abertura de turno, início demo, sincronização multiaba + proteção de rascunho, remoção seletiva de demo + recarga, restauração demo + troca `pt-BR`/`en`, modo escuro `rgb(0, 0, 0)` + persistência em `PEND-104` + folha A4 branca, passagem em 4 etapas, Service Worker `25/25` + recarga offline, acessibilidade `Tab`/`Escape`) e matriz responsiva **`80/80`** (`8` rotas × `2` temas × `5` larguras) aprovados com **`0` erros de console, `0` exceções e `0` requisições 404/5xx**.

---

## [4.3.0-rc.1] — Estabilização Final e Excelência de Produto (V4.3)

### Segurança e Backup (Etapa 1)
- **Inspeção binária PKZIP independente de internos do JSZip (`src/lib/field/export.ts`):** criado `inspectRawZipEntries()` lendo *End of Central Directory*, *Central Directory Headers* e *Local File Headers* diretamente do `ArrayBuffer` **antes** da normalização pelo JSZip — removendo completamente a dependência de `_data?.uncompressedSize`. Rejeita ZIP truncado/corrompido, ZIP64, múltiplos volumes, *symlinks* Unix, *path traversal*, barras invertidas/duplas/drive letters, nomes duplicados ou conflitantes (raw/case-insensitive), divergência de nome ou tamanho entre CDH e LFH, entradas fora do formato permitido (`manifest.json`, `blobs/`, `blobs/<SAFE_ID>`) e blobs em `blobs/` omitidos do manifesto.
- **Simetria estrita entre exportação e importação:** `buildBackupArchive` agora valida IDs de blob duplicados, profundidade JSON (`assertSafeJsonDepth`), tamanho de `manifest.json` (`<= 10 MB`), soma acumulada incluindo o manifesto (`<= 200 MB`), compactação `DEFLATE` e tamanho **final** do ZIP (`<= 100 MB`). `parseAndVerifyBackupSource` rejeita `.json` `> 10 MB` **antes** de chamar `readText()` e revalida `buffer.byteLength` real em `.zip`.
- **Rollback não destrutivo e integridade de cache (`src/lib/field/db.ts`, `src/App.tsx`):** `commitAtomicRestore` ganhou `keepExistingBlobs` para que desfazer uma restauração após recarga da página nunca apague fotos existentes no IndexedDB; `memoryBlobStore` só é atualizado **após** o `commit` da transação IndexedDB; `writeUnifiedDb` agora propaga erros/quotas de `saveDatabase()`; `handleRestoreBackup`/`handleApplyUnifiedRestore` só gravam ponto de reversão após sucesso efetivo; `onResetDemoData` captura erros e aguarda `getAllBlobs()`.

### Estabilidade e UX (Etapas 2–3)
- **`src/components/LazyChunkErrorBoundary.tsx`:** proteção contra perda silenciosa de alterações não salvas (confirmação em 2 cliques quando `hasUnsavedChanges` está ativo), botão **"Tentar novamente"** sem recarregar, botão **"Voltar ao Turno atual"** e texto honesto sobre preservação apenas do que já está no IndexedDB.
- **`src/components/field/EvidenceImage.tsx`:** revogação imediata de *Object URL* corrompida no `onError`, *fallback* seguro para `fallbackUrl` quando disponível e reset limpo ao trocar de evidência.
- **`src/lib/field/export.ts` (`triggerDownload`) & `src/lib/pwa.ts`:** limpeza garantida de *Object URL* em `try/finally`, reset de `userRequestedReloadRef` se o worker aguardando virar `redundant` e guarda contra recarga duplicada no `controllerchange`.
- **`src/index.css`, `src/components/ConfirmModal.tsx`, `src/views/ConfiguracoesView.tsx`:** estados `:disabled` explícitos para `.sr-btn-danger-outline`, `.sr-tab` e `.sr-tab-active`; `confirmDisabled` bloqueando confirmação visual de restauração quando há falha de integridade SHA-256.

### Higiene, Dependências e Testes (Etapas 5–7)
- **`package.json` & `bun.lock`:** versão atualizada para **`4.3.0-rc.1`** (`"private": true`); removidas 5 dependências inativas do template sem uso em `src/`, `tests/`, `vite.config.ts` ou `index.html` (`@google/genai`, `express`, `dotenv`, `autoprefixer`, `@types/express`), validadas com `bun install --frozen-lockfile` (`84` instalações / `198` pacotes, `0` alterações).
- **Verificação:** `npm run verify:production` aprovado (`tsc --noEmit` `strict: true` `0` erros, `vite build` em **`916ms`** com **`0` avisos**, **`34/34` testes aprovados** incluindo nova suíte V4.3); chunk inicial **`dist/assets/index-Cur2CvRh.js` em `481.36 kB` (`131.56 kB` gzip)** (`jsPDF` isolado no chunk *lazy* `a4-*.js`).
- **Chromium Headless:** SW **`25/25`**, skip link `Tab`, anti-duplicidade na captura rápida, `Esc` fechando gaveta móvel, downloads reais `.ZIP` (`3,429 B`) e `.JSON` (`14,951 B`), papel A4 branco no escuro, matriz responsiva **`40/40`** (`2` temas × `5` larguras × `4` views), recarga offline com rotas *lazy* (`Histórico`, `Configurações`, `Editor A4`) e **`0` erros**.

---

## [4.2.0-rc.1] — Candidata à Homologação Técnica (V4.2)

### Segurança e Confiabilidade
- **`src/lib/field/export.ts`:** adicionados limites e validações simétricas antes da alocação em memória na importação ZIP/JSON: `MAX_BACKUP_ZIP_ENTRIES = 10010`, `MAX_MANIFEST_JSON_DEPTH = 24` (`assertSafeJsonDepth`), validação de *path traversal* em **todas** as entradas do ZIP (`isSafeZipEntryPath`), checagem pré-descompressão do tamanho declarado (`_data.uncompressedSize`) em `manifest.json` e blobs, leitura de `manifest.json` como `uint8array` antes de decodificar UTF-8, checagem de tamanho exato após SHA-256 e limites simétricos em `buildBackupArchive`.
- **`src/views/ConfiguracoesView.tsx`:** alinhado teto inicial de leitura JSON (`10 MB` para manifestos `Field OnePage Report` / `Shift Report Desk`, mantendo `5 MB` via `validateBackupFileSize` para backups JSON de `shift-report-desk`).
- **Auditoria de DOM e memória:** `0` usos de `innerHTML`/`dangerouslySetInnerHTML`/`eval`/`new Function`/`window.open` em `src/`; todos os `URL.createObjectURL` possuem `URL.revokeObjectURL` emparelhado.

### Higiene do Build, Desempenho e Qualidade
- **`vite.config.ts`:** diretório interno `dist/assets/aistudio/` removido automaticamente antes da geração do `dist/sw.js` (e bloqueado em `verifyOfflineOutput`), preservando os originais em `public/assets/aistudio/` e os ativos oficiais em `dist/brand/`.
- **`tsconfig.json`:** ativado **`"strict": true`** (`0` erros).
- **`src/App.tsx` + `src/components/LazyChunkErrorBoundary.tsx`:** `HistoricoView` (`11.84 kB`) e `ConfiguracoesView` (`26.15 kB`) divididos em chunks *lazy* independentes com `ErrorBoundary` acessível para falhas de importação dinâmica.
- **Bundle inicial abaixo de `500 kB` (sem alterar `chunkSizeWarningLimit`):** `dist/assets/index-DFxMHwYR.js` em **`478.92 kB` (`130.92 kB` gzip)** (`-554.16 kB` / `-53.6%` raw e `-56.0%` gzip vs. baseline pré-V4), **0 avisos do Vite**.
- **`package.json`:** versão atualizada de `0.0.0` para **`4.2.0-rc.1`** (mantendo `"private": true`).

### Testes e Verificação
- **`npm run verify:production`:** `tsc --noEmit` (`strict: true`, `0` erros), `vite build` (`998ms`), validação JSON/SW/manifest e **`33/33` testes aprovados** (2 novos testes V4.2 cobrindo JSON profundo, *path traversal*, divergência de tamanho, round-trip de backup, higiene do `dist/`, `strict: true`, versão e isolamento de `jsPDF`).
- **Chromium Headless:** `BOOT_SCRIPTS: ["index-DFxMHwYR.js"]`, Service Worker **`25/25`** em cache, matriz responsiva **`40/40`** (`2` temas × `5` larguras × `4` views), versão `4.2.0-rc.1` exibida em *Sobre*, `.a4-sheet` branca no modo escuro e **todas as 3 rotas *lazy* acessíveis offline** com `0` erros.

---

## [V4.1] — Separação Assíncrona de `jsPDF` (`a4.ts`)

### Alterado
- **Code-splitting completo do motor PDF (`src/lib/field/db.ts`):**
  - Substituído import estático de `deriveRecordStatus` (`./a4.ts`) pelo helper assíncrono `loadDeriveRecordStatus()` (`await import('./a4.ts')`), preservando 100% da medição milimétrica determinística de página única A4 sem duplicar lógica.
  - `jsPDF` saiu completamente do chunk inicial: `dist/assets/index-USBlDA4X.js` caiu de `918.12 kB` (`270.68 kB` gzip) para **`514.20 kB` (`138.78 kB` gzip)** (`-403.92 kB` nesta etapa; **`-518.88 kB` / `-50.2%` raw** e **`-158.76 kB` / `-53.4%` gzip** vs. baseline pré-V4).
  - Novo chunk *lazy* `dist/assets/a4-HCHfpDKP.js` (`404.36 kB` / `131.46 kB` gzip) automaticamente incluído no *precache* do Service Worker (**`22/22` ativos**).
- **Verificação:** `npm run lint` (`0` erros), `npm run build` (`950ms`), `npm test` (`31/31` aprovados) e Chromium headless validando carregamento inicial único (`index-USBlDA4X.js`), `Restaurar dados demo`, recarga offline e abertura do `Editor A4` offline com `0` erros.

---

## [V4.0] — Refinamento, Qualidade e Entrega

### Alterado
- **Design System V4 (`src/index.css`, `src/lib/pwaRules.ts`):**
  - Modo Claro atualizado para `--sr-bg: #F7F8FA`, `--sr-surface: #FFFFFF`, `--sr-surface-subtle/--sr-surface-muted: #F1F3F5`, `--sr-text: #171717`, `--sr-text-muted: #525252` e `background_color` do manifesto PWA em `#F7F8FA`.
  - Modo Escuro *True Black* refinado para `--sr-border: #292929` e `--sr-text-muted/--sr-nav-text: #A3A3A3` mantendo `--sr-bg: #000000`, `--sr-nav-bg: #0A0A0A`, `--sr-surface: #121212`, `--sr-surface-elevated/--sr-input-bg: #181818`, `--sr-text: #F5F5F5` e `--sr-primary: #4169E1`.
  - Adicionado utilitário `.sr-skeleton` com `prefers-reduced-motion` herdado globalmente para carregamento de rotas sob demanda.
- **Autoria e higiene de URLs (`src/views/ConfiguracoesView.tsx`):**
  - Bio expandida na seção *Sobre*: *"Desenvolvedor independente com experiência em manutenção industrial e desenvolvimento de soluções open source."*
  - Removida referência a `toliveiralima.dev` de `aria-label` e `alt` do logotipo do portfólio (mantendo `https://toliveiralima.pages.dev/` como URL ativa e `mailto:toliveiralima.dev@outlook.com` exclusivamente como e-mail profissional).
- **Entrada rápida (`src/views/TurnoAtualView.tsx`):**
  - Adicionada proteção leve contra envio duplo acidental (mesmo modo e texto em janela de `1.5s`), limpando o campo e o estado `isDirty` com feedback `role="status"` em vez de bloquear a navegação.
- **Code-splitting e performance (`src/App.tsx`, `src/views/ConfiguracoesView.tsx`):**
  - `RelatoriosCampoView` carregado sob demanda via `React.lazy` + `<Suspense>` (chunk `RelatoriosCampoView-*.js`: `95.83 kB` / `22.84 kB` gzip).
  - `src/lib/field/export.ts` importado dinamicamente nas ações de backup/restauração `.ZIP` e JSON legado do Field (chunk `export-*.js`: `22.61 kB` / `7.49 kB` gzip).
  - Chunk principal `dist/assets/index-*.js` reduzido de `1,033.08 kB` (`297.54 kB` gzip) para `918.12 kB` (`270.68 kB` gzip) — redução de **`114.96 kB` (`26.86 kB` gzip)**.

### Testes e Documentação
- Adicionado 31º teste automatizado verificando higiene de URLs de autoria, manifesto V4 e ausência de branding Orbit.
- Atualizadas asserções de tokens e contraste WCAG em `tests/run-tests.ts` (**31/31** aprovados).
- Criados `CHANGELOG.md`, `docs/ARCHITECTURE.md`, `docs/DESIGN-SYSTEM.md`, `docs/QA-REPORT.md` e `docs/KNOWN-ISSUES.md`; atualizados `README.md`, `docs/UX-BENCHMARK.md` e `docs/HANDOFF.md`.

---

## [Fase 3] — Refinamento UX, Marca Oficial e Autoria (`a25b8ef`)
- Incorporados ativos oficiais da marca *Shift Report Desk* (Opção A) e wordmarks publicados do desenvolvedor em `/public/brand/` com validação SHA-256 e dimensões IHDR.
- Captura em campo simplificada em 2 passos com `<details>` recolhível para campos opcionais/GPS, modal de zoom acessível (`Escape` + retorno de foco) e seção *Sobre* em `Configurações`.
- **30/30** testes automatizados aprovados.

## [Fase 2] — Integração Original do Field OnePage Report (`09103ae`)
- Integrados todos os 27 arquivos originais do *Field OnePage Report* (`12/12` módulos via `src/lib/fieldIntegration.ts`) ao banco unificado `shift-record-db` (`schemaVersion: 3`) e shell único `AppShell`.
- Motor A4 estrito de 1 página, exportação PDF/ZIP (`SHA256SUMS.txt`), comparação antes/depois, consentimento explícito de câmera/GPS e backup/restauração unificados.
- **29/29** testes automatizados aprovados.

## [Fase 1 & Baseline] — Unificação Inicial e Modo Preto Real (`9df722a` → `a4056ee` → `07546fc`)
- Checkpoint inicial do *Shift Record* (`9df722a`), marca *Shift Report Desk* (`a4056ee`) e migração do modo escuro para *True Black* (`#000000`) com azul royal `#4169E1` (`07546fc`).
