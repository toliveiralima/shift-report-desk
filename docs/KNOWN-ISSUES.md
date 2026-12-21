# Shift Report Desk — Limitações Conhecidas e Próximos Passos (`4.4.0-rc.1`)

Este registro lista exclusivamente limitações técnicas reais verificadas após a entrega V4.4 (`4.4.0-rc.1`).

## 1. Tamanho do Bundle Principal, Pacote e Higiene de Build (Resolvidos)
- **Bundle inicial:** `dist/assets/index-Cw40uzsx.js` em **`498.65 kB` (`136.47 kB` gzip)** (`jsPDF? false`), mantendo-se abaixo de `500 kB` com **0 avisos do Vite**. Chunks *lazy* independentes: `HistoricoView` (`12.17 kB`), `ConfiguracoesView` (`26.59 kB`), `export` (`32.98 kB`), `RelatoriosCampoView` (`96.01 kB`), `a4`/`jsPDF` (`404.36 kB`).
- **Higiene `dist/` e `package.json`:** nome do pacote atualizado para `"shift-report-desk"` (`"version": "4.4.0-rc.1"`); `dist/assets/aistudio/` removido automaticamente antes da geração do `sw.js` e verificado em teste (`39/39`), mantendo `public/assets/aistudio/` intacto no ambiente de desenvolvimento.
- **Dependências:** removidas 5 dependências inativas do template (`@google/genai`, `express`, `dotenv`, `autoprefixer`, `@types/express`), lockfile sincronizado.

## 2. Fotografias de Demonstração Históricas
- **Situação atual:** 4 arquivos `.jpg` citados em referências de demonstração originais do pacote *Field OnePage Report* não foram enviados nos anexos.
- **Decisão adotada:** nenhum arquivo binário fictício foi inventado; registros demo funcionam com placeholders claros e upload real de câmera/galeria preservado integralmente. A flag de build `__HAS_FIELD_DEMO_IMAGES__` evita requisições HTTP 404 em servidores estritos enquanto `src/assets/images/` não existir, habilitando o carregamento automaticamente caso os arquivos originais sejam adicionados.

## 3. Primeira Experiência, Concorrência Multiaba e Cobertura `en`
- **Primeira execução e remoção seletiva de demo (Resolvido na V4.4):** armazenamento vazio exige escolha explícita (*Começar com ambiente vazio* ou *Explorar demonstração*); *Remover apenas demo* exclui apenas registros `isDemo: true` preservando registros reais e sua integridade referencial após recarga.
- **Múltiplas abas locais (Resolvido na V4.4):** controle otimista por `revision` em transação IndexedDB + sincronização automática via `BroadcastChannel` e proteção de rascunhos locais não salvos.
- **Idioma `en`:** a interface principal, navegação, títulos de telas, alertas, acessibilidade e configurações já respondem à seleção `pt-BR` / `en` com sincronização de `<html lang>`, enquanto alguns textos secundários de telas internas do módulo Field permanecem em `pt-BR` (rotulado honestamente como *Interface parcial*). Registros criados pelo operador nunca são traduzidos automaticamente.

## 4. Validações que Exigem Dispositivo ou Ambiente Externo (Antigravity)
- Instalação nativa PWA em tela inicial (Android Chrome / iOS Safari).
- Captura real de câmera traseira e permissão de geolocalização GPS em dispositivo móvel.
- Leitores de tela nativos (VoiceOver, TalkBack, NVDA).
- Impressão física em papel A4 via spooler de impressora.
- Verificação complementar em Firefox e Safari/WebKit físicos.

## 5. Licença do Repositório e Higiene de Publicação GitHub
- `package.json` mantém `"private": true` e não há arquivo `LICENSE`. A **Apache License 2.0** foi auditada como opção preferencial compatível com todas as dependências em [`docs/LICENSING.md`](./LICENSING.md) e aguarda aprovação explícita do proprietário (`toliveiralima`).
- Os diretórios internos do ambiente AI Studio (`.aistudio/`, `public/assets/aistudio/`, `design/` e `metadata.json`) foram incluídos no `.gitignore` para nunca serem enviados ao repositório público no GitHub; caso o proprietário migre um histórico Git prévio que já os rastreava, deve removê-los do índice ou inicializar um repositório limpo conforme [`docs/HANDOFF.md`](./HANDOFF.md).
