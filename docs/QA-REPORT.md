# Shift Report Desk — Relatório de QA e Verificação (`4.4.0-rc.1`)

Data da execução: **2026-12-20** · Build verificado: `dist/` (`vite v8.4.4`, `NODE_ENV=production`, `"strict": true`) · Pacote: `shift-report-desk@4.4.0-rc.1`

## 1. Suíte Automatizada, Tipos e Build

| Verificação | Comando | Resultado Real |
| --- | --- | --- |
| Pipeline completo (`lint` + `build` + checks `dist/` + `test`) | `npm run verify:production` | **Sucesso** (`exit 0`) |
| Checagem estrita de tipos (`"strict": true`) | `npm run lint` (`tsc --noEmit`) | **0 erros** (`exit 0`) |
| Build de produção + higiene `dist/` + geração PWA | `npm run build` | **Sucesso em `898ms`, 0 avisos** (`exit 0`) |
| Testes automatizados (domínio, PKZIP *streaming*/CRC-32, concorrência multiaba, onboarding/demo seletivo, i18n, A4, PDF/ZIP, PWA/SW, WCAG e autoria) | `npm test` (`tsx tests/run-tests.ts`) | **39/39 aprovados** (`exit 0`) |

### Saída de chunks (`dist/` — `4.4.0-rc.1`)
- `dist/index.html`: `2.59 kB` (`1.09 kB` gzip)
- `dist/assets/index-Dbw2VuMq.css`: `45.44 kB` (`9.24 kB` gzip)
- `dist/assets/upload-CLOXFgjg.js`: `0.56 kB` (`0.32 kB` gzip) — *lazy*
- `dist/assets/HistoricoView-Bo5kq2vl.js`: `12.17 kB` (`3.46 kB` gzip) — *lazy*
- `dist/assets/ConfiguracoesView-BxZwaIpK.js`: `26.59 kB` (`7.72 kB` gzip) — *lazy*
- `dist/assets/purify.es-BKhw-OoW.js`: `32.39 kB` (`12.87 kB` gzip)
- `dist/assets/export-BRrIYToI.js`: `32.98 kB` (`10.47 kB` gzip) — *lazy*
- `dist/assets/jszip.min-BvvUzvEi.js`: `95.86 kB` (`28.46 kB` gzip) — *lazy*
- `dist/assets/RelatoriosCampoView-Do88JTQW.js`: `96.01 kB` (`22.92 kB` gzip) — *lazy*
- `dist/assets/index.es-Bh3zaHkj.js`: `160.42 kB` (`52.47 kB` gzip)
- `dist/assets/html2canvas-hiHGMiAC.js`: `198.81 kB` (`46.36 kB` gzip)
- `dist/assets/a4-CaUHq4Oy.js`: `404.36 kB` (`131.46 kB` gzip) — *lazy* (`jsPDF? true`)
- `dist/assets/index-Cw40uzsx.js`: **`498.65 kB` (`136.47 kB` gzip)** (`jsPDF? false`, **< 500 kB**, zero avisos do Vite)
- `dist/sw.js`: **`25/25`** ativos em *precache* (`Has aistudio? false`)

## 2. Verificação Real em Chromium Headless (`4.4.0-rc.1`)

Ambiente: `/ms-playwright/chromium_headless_shell-1247` servindo `dist/` via HTTP estático estrito (404 para arquivos ausentes) em `127.0.0.1:0`.

| Caso verificado | Resultado Observado |
| --- | --- |
| Erros de runtime e rede (E2E + Matriz 80 cenários) | `consoleErrors: 0`, `pageErrors: 0`, `failedRequests: 0`, `404: 0` |
| **Fluxo A** — Primeira execução (*Começar com ambiente vazio*) | Exibe escolha explícita; inicia limpo sem demo; persiste escolha após `reload()`; abre turno real em `Abertura de Novo Turno` e retorna automaticamente ao `Turno atual` |
| **Fluxo B** — Primeira execução (*Explorar demonstração*) | Carrega `Turno B (Noturno)`, `PEND-104` e `Relatórios A4 3` em `< 1s` |
| **Fluxo C** — Múltiplas abas (`BroadcastChannel` + proteção de rascunho) | Aba 2 sincroniza automaticamente nova ocorrência criada na Aba 1; com rascunho local em edição na Aba 2, exibe barra *"Carregar versão mais recente"* preservando integralmente o rascunho digitado |
| **Fluxo D** — Remoção seletiva (*Remover apenas demo*) | Remove `PEND-104` e demais registros demo preservando ocorrências reais criadas pelo operador e mantendo integridade referencial íntegra após `reload()` |
| **Fluxo E** — Restauração demo + i18n (`pt-BR` ↔ `en`) | Restaura demo com confirmação; alterna `<html lang="en">` e textos da interface sem traduzir registros do operador; retorna para `<html lang="pt-BR">` |
| **Fluxo F** — Modo Escuro *True Black* + `PEND-104` + A4 branco | `body: rgb(0, 0, 0)` mantido após `reload()`; nota em `PEND-104` persistida após `reload()`; folha `.a4-sheet` mantida em branco puro `rgb(255, 255, 255)` no modo escuro |
| **Fluxo G** — Ciclo completo `Passagens` (4 etapas) | `Concluir revisão` → `Entregar turno` + confirmação → recebimento por operadora distinta (`Carla Nogueira`) + confirmação |
| **Fluxo H** — Service Worker + recarga offline real | SW ativo com **`25/25`** ativos em `CacheStorage`; recarga completa com `Network.emulateNetworkConditions({ offline: true })` aprovada com dados IndexedDB intactos |
| **Fluxo I** — Acessibilidade por teclado | `Tab` move foco para elemento interativo (`A` skip link); `Escape` fecha gaveta móvel (`390×844`) e diálogos |
| **Matriz responsiva completa** | **`80/80` cenários aprovados (`0` falhas)** — `8` rotas (`Turno atual`, `Passagens`, `Ocorrências`, `Pendências`, `Relatórios A4`, `Editor A4`, `Histórico`, `Configurações`) × `2` temas (`Escuro` `rgb(0,0,0)`, `Claro` `rgb(247,248,250)`) × `5` larguras (`320`, `390`, `768`, `1024`, `1440`) com `scrollWidth <= innerWidth` e `.a4-sheet = rgb(255,255,255)` |

### Defeitos reais detectados e corrigidos durante a homologação P08 (`912407e`)
1. `migrateDatabaseToCurrent()` não preservava `revision`, o que gerava falso conflito entre abas na primeira gravação após `reload()` — corrigido com teste de regressão #39.
2. `App.tsx` (`onOpenShift`) não redirecionava automaticamente para `turno-atual` após abrir um novo turno — corrigido.
3. `removeDemoDataOnly()` removia o turno demo pai mesmo quando o operador havia registrado ocorrências/pendências reais nele, podendo criar referências órfãs após `reload()` — corrigido preservando e desmarcando (`isDemo: false`) turnos com registros reais vinculados (teste #37 expandido).

## 3. Não Executado / Dependente de Hardware ou Decisão Externa
- Instalação nativa de PWA em Android/iOS real (manifesto + SW validados em Chromium desktop headless).
- Teste físico de câmera traseira e GPS em campo aberto.
- Impressão física em papel A4 em impressora real.
- Testes com leitores de tela reais (NVDA, VoiceOver, TalkBack).
- Escolha da licença (`LICENSE`) — mantido `"private": true` pendente de aprovação do proprietário.
- Inclusão dos 4 JPGs históricos originais de demonstração do pacote *Field OnePage Report* (não fornecidos).
