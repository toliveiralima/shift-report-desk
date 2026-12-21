# Shift Report Desk — Design System V4

Todos os tokens semânticos residem em `src/index.css` e são mapeados para utilitários Tailwind v4 via `@theme inline`. Nenhuma superfície estrutural utiliza tons *navy* ou azul-ardósia no modo escuro.

## 1. Paleta de Tokens Semânticos

### Modo Escuro — Preto Real (`class="dark"`)
| Token | Hex | RGB | Uso |
| --- | --- | --- | --- |
| `--sr-bg` | `#000000` | `rgb(0, 0, 0)` | Canvas principal |
| `--sr-nav-bg` | `#0A0A0A` | `rgb(10, 10, 10)` | Barra lateral e navegação móvel |
| `--sr-surface` | `#121212` | `rgb(18, 18, 18)` | Cards e painéis |
| `--sr-surface-elevated` / `--sr-input-bg` | `#181818` | `rgb(24, 24, 24)` | Superfícies elevadas, *hover*, inputs e item ativo neutro |
| `--sr-border` | `#292929` | `rgb(41, 41, 41)` | Bordas estruturais |
| `--sr-text` | `#F5F5F5` | `rgb(245, 245, 245)` | Texto primário |
| `--sr-text-muted` / `--sr-nav-text` | `#A3A3A3` | `rgb(163, 163, 163)` | Texto secundário e navegação inativa |
| `--sr-primary` | `#4169E1` | `rgb(65, 105, 225)` | CTA primário, foco, links e indicador de aba ativa |

### Modo Claro — Neutro (`:root`)
| Token | Hex | RGB | Uso |
| --- | --- | --- | --- |
| `--sr-bg` | `#F7F8FA` | `rgb(247, 248, 250)` | Canvas principal e `background_color` do manifesto PWA |
| `--sr-surface` | `#FFFFFF` | `rgb(255, 255, 255)` | Cards, inputs e navegação |
| `--sr-surface-subtle` / `--sr-surface-muted` | `#F1F3F5` | `rgb(241, 243, 245)` | Áreas secundárias, skeletons e badges neutros |
| `--sr-text` | `#171717` | `rgb(23, 23, 23)` | Texto primário |
| `--sr-text-muted` | `#525252` | `rgb(82, 82, 82)` | Texto secundário |
| `--sr-primary` | `#4169E1` | `rgb(65, 105, 225)` | CTA primário e acentos |

### Papel Técnico A4 (`.sr-a4-paper`, `.a4-sheet`, `@media print`)
- Sempre papel branco `#FFFFFF`, tinta `#0F172A` e `color-scheme: light` nos dois temas.
- Fotografias (`.evidence-photo`) sem filtros CSS para fidelidade documental.

## 2. Contraste Medido (WCAG 2.2)

| Par (Primeiro plano / Fundo) | Razão | Nível |
| --- | --- | --- |
| `#FFFFFF` sobre `#4169E1` | `4.85:1` | AA |
| `#F5F5F5` sobre `#000000` | `>= 15.0:1` (validado em teste) | AAA |
| `#A3A3A3` sobre `#000000` | `8.33:1` | AAA |
| `#A3A3A3` sobre `#121212` | `7.43:1` | AAA |
| `#A3A3A3` sobre `#181818` | `7.04:1` | AAA |
| `#171717` sobre `#FFFFFF` | `17.93:1` | AAA |
| `#525252` sobre `#FFFFFF` | `7.81:1` | AAA |
| `#525252` sobre `#F7F8FA` | `7.35:1` | AAA |

## 3. Componentes, Ergonomia e Marca

- **Tipografia:** `Inter` (`system-ui` fallback) para interface e `Source Code Pro` (`ui-monospace`) para IDs, horários, versões e hashes (`tabular-nums`).
- **Alvos táteis:** altura mínima `44px` em botões, tabs, inputs, links e itens de navegação (`.sr-btn-*`, `.sr-tab*`, `.sr-input`, `.sr-nav-item*`); barra móvel fixa `56px` + `env(safe-area-inset-bottom)`.
- **Foco e movimento:** `outline: 2px solid var(--sr-focus-ring)` em `:focus-visible`, `@media (prefers-reduced-motion: reduce)` reduzindo animações e transições, e classe `.sr-skeleton` para placeholders de carregamento sob demanda.
- **Marca:** ativos originais do produto em `/public/brand/` (`simbolo-color.svg`, `simbolo-white.svg`, `simbolo-mono.svg`, `favicon.svg`, `icone-app.svg`, PNGs `32/192/512` `purpose: "any"`) e wordmarks do desenvolvedor em `/public/brand/developer/` alternados automaticamente conforme tema resolvido apenas dentro de `Configurações → Sobre`.
