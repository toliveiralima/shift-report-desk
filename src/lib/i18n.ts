import type { LanguageId } from '../types/shift.ts';

export const UI_TEXT: Record<
  LanguageId,
  {
    brandName: string;
    subtitle: string;
    navCurrentShift: string;
    navHandovers: string;
    navOccurrences: string;
    navPending: string;
    navFieldReports: string;
    navHistory: string;
    navSettings: string;
    mobileNavShift: string;
    mobileNavHandover: string;
    mobileNavPending: string;
    mobileNavReports: string;
    mobileNavHistory: string;
    mobileNavSettings: string;
    mobileMenuOpen: string;
    mobileMenuClose: string;
    localStorageReady: string;
    localMemoryFallback: string;
    offlineReadyLabel: string;
    offlineActiveLabel: string;
    offlineDevNotice: string;
    offlinePendingLabel: string;
    offlineErrorLabel: string;
    toggleTheme: string;
    themeLight: string;
    themeDark: string;
    themeSystem: string;
    safetyNotice: string;
    timezonePrefix: string;
    demoLabel: string;
    skipToMain: string;
    primaryNavAria: string;
    mobileMenuAria: string;
    fullNavAria: string;
    mobileNavAria: string;
    openPendingAria: (count: number) => string;
    pwaUpdateMessage: string;
    pwaUpdateButton: string;
    dismissLabel: string;
    downloadBackupJson: string;
    loadLatestVersion: string;
    settingsTitle: string;
    settingsSubtitle: string;
    appearanceTitle: string;
    preferencesTitle: string;
    explicitTimezone: string;
    defaultNightSchedule: string;
    defaultArea: string;
    interfaceLanguage: string;
    savePreferences: string;
    backupSectionTitle: string;
    pwaSectionTitle: string;
    scopePrivacyTitle: string;
    aboutTitle: string;
    developedBy: string;
    mobileMenuShort: string;
    openShiftAction: string;
    noActiveShiftTitle: string;
    occurrencesTitle: string;
    pendingQueueTitle: string;
    historyTitle: string;
    clearFilters: string;
    newPendingAction: string;
  }
> = {
  'pt-BR': {
    brandName: 'Shift Report Desk',
    subtitle: 'Turnos, Ocorrências e Relatórios A4',
    navCurrentShift: 'Turno atual',
    navHandovers: 'Passagens',
    navOccurrences: 'Ocorrências',
    navPending: 'Pendências',
    navFieldReports: 'Relatórios A4',
    navHistory: 'Histórico',
    navSettings: 'Configurações',
    mobileNavShift: 'Turno',
    mobileNavHandover: 'Passagem',
    mobileNavPending: 'Pendências',
    mobileNavReports: 'Relatórios',
    mobileNavHistory: 'Histórico',
    mobileNavSettings: 'Config',
    mobileMenuOpen: 'Abrir menu completo de navegação',
    mobileMenuClose: 'Fechar menu de navegação',
    localStorageReady: 'Armazenamento local (IndexedDB)',
    localMemoryFallback: 'Local · Modo memória',
    offlineReadyLabel: 'Offline pronto (SW + IndexedDB)',
    offlineActiveLabel: 'Modo offline ativo (SW + IndexedDB)',
    offlineDevNotice: 'IndexedDB local · SW apenas em build',
    offlinePendingLabel: 'IndexedDB local · Cache offline pendente',
    offlineErrorLabel: 'IndexedDB local · Cache offline indisponível',
    toggleTheme: 'Alternar tema',
    themeLight: 'Claro',
    themeDark: 'Escuro',
    themeSystem: 'Sistema',
    safetyNotice:
      'Aviso operacional: Shift Report Desk preserva o histórico de passagem entre turnos e relatórios técnicos locais. Não substitui alarmes, Permissões de Trabalho (PT), bloqueios LOTO ou procedimentos de emergência.',
    timezonePrefix: 'Fuso',
    demoLabel: 'Dados demo rotulados · Local-first',
    skipToMain: 'Ir para o conteúdo principal',
    primaryNavAria: 'Navegação principal',
    mobileMenuAria: 'Menu completo de navegação',
    fullNavAria: 'Navegação completa',
    mobileNavAria: 'Navegação mobile',
    openPendingAria: (count: number) => `${count} pendências abertas`,
    pwaUpdateMessage:
      'Nova versão do aplicativo pronta em cache de segundo plano. Seus rascunhos e dados no IndexedDB permanecem preservados até você confirmar a recarga.',
    pwaUpdateButton: 'Atualizar agora',
    dismissLabel: 'Dispensar',
    downloadBackupJson: 'Baixar Backup JSON',
    loadLatestVersion: 'Carregar versão mais recente',
    settingsTitle: 'Configurações, Aparência e Backup Local',
    settingsSubtitle:
      'Escolha o tema (Claro, Escuro ou Sistema), defina fuso horário explícito, escala noturna, idioma (PT-BR / EN) e realize backup/restauração JSON e ZIP versionado.',
    appearanceTitle: 'Aparência (Tema)',
    preferencesTitle: 'Preferências de Turno e Fuso',
    explicitTimezone: 'Fuso horário explícito',
    defaultNightSchedule: 'Escala padrão do turno noturno',
    defaultArea: 'Área / Unidade padrão',
    interfaceLanguage: 'Idioma da interface',
    savePreferences: 'Salvar preferências',
    backupSectionTitle: 'Backup e Restauração Local (.ZIP Completo e .JSON)',
    pwaSectionTitle: 'Carregamento Offline e Instalação (PWA)',
    scopePrivacyTitle: 'Escopo operacional e privacidade local',
    aboutTitle: 'Sobre o Shift Report Desk',
    developedBy: 'Desenvolvido por',
    mobileMenuShort: 'Menu',
    openShiftAction: 'Abrir turno',
    noActiveShiftTitle: 'Nenhum turno em andamento',
    occurrencesTitle: 'Ocorrências Cronológicas',
    pendingQueueTitle: 'Fila de Pendências',
    historyTitle: 'Histórico de Turnos e Passagens',
    clearFilters: 'Limpar filtros',
    newPendingAction: 'Nova pendência',
  },
  en: {
    brandName: 'Shift Report Desk',
    subtitle: 'Shifts, Logs & A4 Reports',
    navCurrentShift: 'Current shift',
    navHandovers: 'Handovers',
    navOccurrences: 'Occurrences',
    navPending: 'Pending items',
    navFieldReports: 'A4 Reports',
    navHistory: 'History',
    navSettings: 'Settings',
    mobileNavShift: 'Shift',
    mobileNavHandover: 'Handover',
    mobileNavPending: 'Pending',
    mobileNavReports: 'Reports',
    mobileNavHistory: 'History',
    mobileNavSettings: 'Settings',
    mobileMenuOpen: 'Open full navigation menu',
    mobileMenuClose: 'Close navigation menu',
    localStorageReady: 'Local storage (IndexedDB)',
    localMemoryFallback: 'Local · Memory mode',
    offlineReadyLabel: 'Offline ready (SW + IndexedDB)',
    offlineActiveLabel: 'Offline mode active (SW + IndexedDB)',
    offlineDevNotice: 'Local IndexedDB · SW active in build',
    offlinePendingLabel: 'Local IndexedDB · Offline cache pending',
    offlineErrorLabel: 'Local IndexedDB · Offline cache unavailable',
    toggleTheme: 'Switch theme',
    themeLight: 'Light',
    themeDark: 'Dark',
    themeSystem: 'System',
    safetyNotice:
      'Operational notice: Shift Report Desk preserves shift handover history and local technical reports. It does not replace alarms, Work Permits (PT), LOTO lockouts, or emergency procedures.',
    timezonePrefix: 'Timezone',
    demoLabel: 'Labeled demo data · Local-first',
    skipToMain: 'Skip to main content',
    primaryNavAria: 'Primary navigation',
    mobileMenuAria: 'Full navigation menu',
    fullNavAria: 'Full navigation',
    mobileNavAria: 'Mobile navigation',
    openPendingAria: (count: number) => `${count} open pending items`,
    pwaUpdateMessage:
      'A new app version is ready in the background cache. Your drafts and IndexedDB records remain preserved until you confirm the reload.',
    pwaUpdateButton: 'Update now',
    dismissLabel: 'Dismiss',
    downloadBackupJson: 'Download JSON Backup',
    loadLatestVersion: 'Load latest version',
    settingsTitle: 'Settings, Appearance & Local Backup',
    settingsSubtitle:
      'Choose your theme (Light, Dark, or System), set an explicit timezone, night shift schedule, interface language (PT-BR / EN), and manage versioned JSON and ZIP backups.',
    appearanceTitle: 'Appearance (Theme)',
    preferencesTitle: 'Shift & Timezone Preferences',
    explicitTimezone: 'Explicit timezone',
    defaultNightSchedule: 'Default night shift schedule',
    defaultArea: 'Default area / unit',
    interfaceLanguage: 'Interface language',
    savePreferences: 'Save preferences',
    backupSectionTitle: 'Local Backup & Restore (Full .ZIP & .JSON)',
    pwaSectionTitle: 'Offline Loading & Installation (PWA)',
    scopePrivacyTitle: 'Operational scope & local privacy',
    aboutTitle: 'About Shift Report Desk',
    developedBy: 'Developed by',
    mobileMenuShort: 'Menu',
    openShiftAction: 'Open shift',
    noActiveShiftTitle: 'No shift in progress',
    occurrencesTitle: 'Chronological Occurrences',
    pendingQueueTitle: 'Pending Queue',
    historyTitle: 'Shift & Handover History',
    clearFilters: 'Clear filters',
    newPendingAction: 'New pending item',
  },
};
