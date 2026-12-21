# Shift Report Desk — Referências Funcionais de UX, Marca e Acessibilidade (Fase 3)

Este documento registra as decisões funcionais de experiência, identidade visual e acessibilidade aplicadas ao **Shift Report Desk**, inspiradas exclusivamente por práticas operacionais de referência — sem copiar layouts proprietários e sem introduzir módulos fora de escopo (CMMS, ordens de serviço completas, chat, IA generativa, telemetria ou serviços externos).

---

## 1. Benchmarks Funcionais Aplicados

| Referência funcional | Princípio operacional adotado | Aplicação no Shift Report Desk |
| --- | --- | --- |
| **MaintainX** | Captura em campo ágil, evidência fotográfica imediata, clareza de contexto e operação offline real | `FieldCaptureView` consolidado em **2 passos essenciais** (`1. Contexto e Ocorrência`, `2. Observações e Evidências`) com detalhes opcionais (tags, vínculos cruzados, GPS sob consentimento explícito) em `<details>` recolhível; captura com Câmera/Galeria, legenda, classificação Antes/Depois/Anexo e modal de ampliação (`EvidenceZoomModal`). |
| **j5 Shift Handover / Octave Tempo** | Diário cronológico contínuo através da meia-noite, revisão estruturada de passagem e responsabilidade declarada | `TurnoAtualView` destaca contexto compacto do turno (horário, fuso explícito, status, indicador local/SW), até **3 pendências urgentes** com atalho para a fila completa, entrada rápida única sem competir CTAs, e `PassagensView` em 4 etapas independentes com *snapshot* imutável. |
| **SafetyCulture** | Evidência fotográfica verificável (antes/depois), integridade de arquivos e relatórios objetivos de página única | `FieldEvidenceView` preserva arquivos originais em IndexedDB (`SHA-256`), exporta cópia sanitizada sem EXIF, oferece zoom acessível e `FieldEditorView` garante folha A4 exata de 1 página sem truncamento silencioso (com redirecionamento reversível do excedente para Anexo PDF/ZIP). |
| **GOV.UK Task List & WCAG 2.2 AA** | Fluxos curtos, estados textuais inequívocos, metas táteis >= 44px, navegação por teclado e foco visível | *Roving tabindex* em abas de captura e comparação móvel; `EvidenceZoomModal`, `ConfirmModal` e drawer móvel com `Tab` *trap*, fechamento por `Escape` e restauração de foco ao elemento acionador; texto de status explícito acompanhado de ícone (evitando depender apenas de cor ou excesso de *badges*); contraste mínimo AA em Claro e Preto Real (`#000000`). |
| **Fluent 2 & Material Design 3** | Hierarquia clara de superfícies neutras, elevação contida sem excesso de sombras e foco/toque consistentes | Escala de camadas semânticas V4 (`#000000` → `#0A0A0A` → `#121212` → `#181818` / `#292929` no escuro; `#F7F8FA` → `#FFFFFF` → `#F1F3F5` no claro), `44px` de alvo tátil mínimo e barra móvel adaptada a `safe-area-inset`. |
| **Linear & GitHub Primer** | Densidade operacional compacta, atalhos de teclado sem atrapalhar formulários e estados vazios acionáveis | Atalho `/` para busca no turno atual, proteção anti-duplicidade na entrada rápida, *skeleton* discreto em rota *lazy* e distinção tipográfica (`Source Code Pro` tabular para IDs, horários e hashes). |

---

## 2. Identidade Visual e Autoria

- **Marca do produto (Opção A aprovada):** arquivos originais extraídos com verificação de integridade SHA-256 em `/public/brand/`:
  - Vetores: `simbolo-color.svg`, `simbolo-white.svg`, `simbolo-mono.svg`, `favicon.svg`, `icone-app.svg`.
  - PNGs oficiais verificados: `icone-app-192.png` (`192×192`, `purpose: "any"`), `icone-app-512.png` (`512×512`, `purpose: "any"`), `favicon-32.png` (`32×32`). Não declara `maskable` sem validação de área segura.
  - Exibição discreta de `simbolo-color.svg` na barra lateral desktop, cabeçalho móvel, drawer, seção *Sobre* e cabeçalho da folha A4 (sem deslocar a geometria de 1 página).
- **Autoria do desenvolvedor:** seção dedicada **"Sobre o Shift Report Desk"** dentro de `Configurações` (`ConfiguracoesView`), exibindo versão real do `package.json` (`__APP_VERSION__`), crédito a **Thiago Oliveira Lima** com experiência em manutenção industrial, links explícitos para GitHub, Portfólio e contato por `mailto:`, e logotipo `/brand/developer/toliveiralima-wordmark-dark.svg` ou `toliveiralima-wordmark-light.svg` alternado automaticamente conforme o tema resolvido. Nunca exibido como barra fixa global nem no corpo do relatório técnico A4.
