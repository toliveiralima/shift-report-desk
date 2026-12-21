# Shift Report Desk — Arquitetura Técnica

## 1. Visão Geral

O **Shift Report Desk** é uma SPA **local-first** (React 19 + TypeScript + Vite 8 + Tailwind CSS v4) sem backend obrigatório, sem telemetria e sem chaves de API pagas. Toda a persistência ocorre no navegador via **IndexedDB** (`shift-record-db`, `SHIFT_DB_VERSION = 2`) com *precache* estático offline gerado pelo **Service Worker** em produção (`dist/sw.js`).

```text
FirstRunChoice (início explícito: ambiente vazio vs. demonstração, somente quando IndexedDB vazio)
AppShell (Sidebar desktop / Bottom bar mobile safe-area)
 └── App.tsx (Orquestração, multiaba BroadcastChannel, deep-linking, guarda isDirty, theme/lang sync, PWA status)
      ├── TurnoAtualView        (diário cronológico, até 3 urgentes, entrada rápida c/ anti-duplicidade)
      ├── AbrirTurnoView        (templates de turno, fuso explícito, virada de meia-noite, retorno ao Turno atual)
      ├── OcorrenciasView       (fatos + histórico de revisões + conversão -> A4)
      ├── PendenciasView        (fila filtrável Lista/Quadro, IDs PEND-XXX)
      ├── PendenciaDetalheView  (notas, trilha de auditoria, vínculo <-> A4)
      ├── PassagensView         (4 etapas: draft -> reviewed -> delivered -> received)
      ├── [React.lazy] HistoricoView     (busca cruzada + CSV/Impressão)
      ├── [React.lazy] ConfiguracoesView (Claro/Preto Real/Sistema, PT-BR/EN, Backup/Restore ZIP/JSON, Remoção seletiva demo, Sobre)
      └── [React.lazy] RelatoriosCampoView
           ├── FieldRecordsView
           ├── FieldCaptureView     (2 passos + câmera/GPS sob consentimento + rascunho)
           ├── FieldEditorView      (prévia/medição A4 1 página + Anexo PDF/ZIP)
           ├── FieldEvidenceView    (antes/depois, zoom acessível, remoção EXIF na exportação)
           └── FieldTemplatesView
```

## 2. Fonte Única de Verdade e IDs Estáveis

| Entidade | Prefixo / Chave | Papel no domínio |
| --- | --- | --- |
| Turno | `SHF-*` | Janela operacional com fuso explícito e suporte a cruzamento de meia-noite. Apenas um turno `open` ativo por vez. |
| Ocorrência | `OCC-*` | Fato cronológico vinculado ao turno (não é pendência); mantém `revisions`. |
| Pendência | `PEND-*` | Ação acompanhada entre turnos com `auditTrail`, responsável, impacto e prazo. |
| Passagem | `HND-*` | *Snapshot* imutável após entrega/recebimento em 4 etapas (`draft` → `reviewed` → `delivered` → `received`). |
| Relatório de Campo A4 | `FOR-*` | Relatório técnico de página única vinculado opcionalmente a `sourceOccurrenceId` / `linkedPendingId`. |
| Evidência (binário) | `blobKey` (store `blobs`) | Foto original preservada com hash `SHA-256`; exclusão protegida contra blobs compartilhados. |

## 3. Persistência, Concorrência Multiaba e Migrações

- **IndexedDB (`shift-record-db`, versão `2`):**
  - Store `state`, chave `'primary'`: `ShiftRecordDatabase` (`schemaVersion: 3`, com contador monotônico `revision` preservado em `migrateDatabaseToCurrent()`).
  - Store `blobs`, chave `id`: arquivos binários das evidências fotográficas.
- **Concorrência otimista entre múltiplas abas (`src/lib/storage.ts`):**
  - Toda gravação regular lê a revisão persistida dentro da mesma transação `readwrite` do IndexedDB, abortando com `StorageConflictError` se `storedRev > expectedRev`.
  - Gravações confirmadas publicam notificação local via `BroadcastChannel` (`shift-report-desk-sync-v1`): abas sem rascunho aberto recarregam o estado automaticamente; abas com formulário sujo (`isDirty`) preservam o rascunho e exibem barra não destrutiva (*Carregar versão mais recente*).
- **Primeira execução e remoção seletiva de demo (`FirstRunChoice` + `removeDemoDataOnly`):**
  - Quando o IndexedDB está vazio (`seedWhenEmpty: false`), nenhum registro demo é inserido silenciosamente; o operador escolhe entre **ambiente vazio** ou **explorar demonstração** (`settings.onboardingChoice`).
  - `removeDemoDataOnly()` remove apenas registros com `isDemo === true` e preserva turnos que contenham registros reais vinculados, garantindo integridade referencial após recarga.
- **`localStorage` (`shift-record-theme`):** `'light' | 'dark' | 'system'` (aplicado antes da primeira pintura em `index.html`).
- **`sessionStorage` (`sr_ui_filters_v1`):** preserva busca, filtros e modo de layout durante a sessão.
- **Backup & Restauração:**
  - JSON (`schemaVersion: 3`) e pacote completo `.ZIP` (`backup.json`, `blobs/`, `manifest.json`, `SHA256SUMS.txt`).
  - Valida pacotes legados de *Shift Record* (`v1`/`v2` → `v3`) e *Field OnePage Report* (`.json`/`.zip`) com pré-visualização, deduplicação por ID, alertas explícitos de conflito (ex.: turno ativo duplicado), escolha manual (*Mesclar* / *Substituir*) e reversão via *snapshot* anterior.

## 4. Code-Splitting e Offline

- `RelatoriosCampoView` (`96.01 kB`), `ConfiguracoesView` (`26.59 kB`) e `HistoricoView` (`12.17 kB`) são carregados sob demanda com `React.lazy` + `<Suspense>` + `LazyChunkErrorBoundary` (recuperação acessível com guarda contra descarte silencioso de alterações não salvas).
- `src/lib/field/export.ts` (`32.98 kB` + `jszip.min` `95.86 kB`) é importado dinamicamente em `App.tsx` e `ConfiguracoesView.tsx`.
- `src/lib/field/db.ts` carrega `deriveRecordStatus` de `src/lib/field/a4.ts` via `import('./a4.ts')` sob demanda (`loadDeriveRecordStatus()`), mantendo `jsPDF` no chunk *lazy* `a4-*.js` (`404.36 kB` / `131.46 kB` gzip) sem duplicar estimadores de quebra de linha.
- Na carga inicial de `Turno atual`, apenas `index-*.js` (**`498.65 kB` / `136.47 kB` gzip**, sem `jsPDF`, **zero avisos do Vite**) é baixado.
- Todos os arquivos de distribuição (`dist/assets/*`, `dist/brand/*`, `index.html`, `manifest.webmanifest`) são incluídos em `PRECACHE_URLS` do `dist/sw.js` (`25/25` ativos validados offline). `dist/assets/aistudio/` é removido no build e bloqueado por verificação automática.

## 5. Fronteiras de Segurança

- `tsconfig.json` com `"strict": true` (`0` erros). Sem `innerHTML`, `dangerouslySetInnerHTML`, `eval`, `new Function`, `window.open`, servidor remoto ou `skipWaiting()` forçado sobre formulários sujos.
- Todos os `URL.createObjectURL` possuem `URL.revokeObjectURL` correspondente (incluindo limpeza imediata em `EvidenceImage` quando a imagem falha ao decodificar e `try/finally` em `triggerDownload`).
- Proteção contra *formula injection* em CSV (`=`, `+`, `-`, `@`, `\t`, `\r`), profundidade máxima JSON (`24` níveis em `domain.ts` e `export.ts`), defesa contra poluição de protótipo (`__proto__`, `constructor`, `prototype`), **inspeção binária PKZIP (`inspectRawZipEntries`) + extração *streaming* com teto real (`extractBoundedRawZipEntry` via `DecompressionStream('deflate-raw')`)** protegendo contra *zip bombs* com cabeçalhos falsificados, sobreposição de blocos compactados, entradas criptografadas, métodos não permitidos, divergência de CRC-32, *symlinks* Unix, ZIP64 e colisões *case-insensitive*, além de allowlist estrita (`manifest.json`, `blobs/`, `blobs/<SAFE_ID>`), simetria de limites entre exportação e importação (`10 MB` manifesto, `15 MB` arquivo, `200 MB` acumulado, `100 MB` ZIP final) e verificação SHA-256 + tamanho exato.
- Persistência atômica com controle de revisão entre abas, sincronização de cache de blobs **após** commit do IndexedDB, propagação explícita de erros/cotas em `writeUnifiedDb()` e opção `keepExistingBlobs` para desfazer restauração após recarga sem apagar fotografias locais.
- Sanitização opcional de metadados EXIF na exportação de cópias de evidências fotográficas (preservando originais).
