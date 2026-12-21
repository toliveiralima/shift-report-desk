import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, ArrowLeft, RefreshCw, RotateCcw } from 'lucide-react';

interface LazyChunkErrorBoundaryProps {
  children: ReactNode;
  sectionLabel: string;
  hasUnsavedChanges?: boolean;
  onGoHome?: () => void;
}

interface LazyChunkErrorBoundaryState {
  hasError: boolean;
  confirmReload: boolean;
}

export class LazyChunkErrorBoundary extends Component<
  LazyChunkErrorBoundaryProps,
  LazyChunkErrorBoundaryState
> {
  state: LazyChunkErrorBoundaryState = {
    hasError: false,
    confirmReload: false,
  };

  static getDerivedStateFromError(): LazyChunkErrorBoundaryState {
    return { hasError: true, confirmReload: false };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Handled gracefully with fallback UI; no external telemetry.
  }

  private handleRetry = () => {
    this.setState({ hasError: false, confirmReload: false });
  };

  private handleReloadRequest = () => {
    if (this.props.hasUnsavedChanges && !this.state.confirmReload) {
      this.setState({ confirmReload: true });
      return;
    }
    this.setState({ hasError: false, confirmReload: false });
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  private handleGoHome = () => {
    this.setState({ hasError: false, confirmReload: false });
    this.props.onGoHome?.();
  };

  render() {
    if (this.state.hasError) {
      const warnUnsaved = Boolean(this.props.hasUnsavedChanges);
      return (
        <section
          role="alert"
          className="sr-card p-5 sm:p-6 flex flex-col items-start gap-3"
        >
          <div className="flex items-center gap-2 text-sr-danger font-semibold text-[15px]">
            <AlertTriangle className="w-5 h-5 shrink-0" aria-hidden="true" />
            <span>Não foi possível carregar {this.props.sectionLabel}</span>
          </div>
          <p className="text-[13px] text-sr-muted max-w-prose leading-relaxed">
            O módulo local não respondeu ou houve uma atualização pendente do aplicativo. Os dados já salvos no IndexedDB permanecem intactos; alterações ainda não salvas em formulários abertos não são garantidas após recarregar a página.
          </p>

          {warnUnsaved && (
            <div className="p-3 rounded-md sr-badge-warning text-[12px] font-medium max-w-prose">
              <strong>Atenção — alterações em andamento:</strong>{' '}
              {this.state.confirmReload
                ? 'Clique novamente em "Confirmar recarga" apenas se aceitar descartar dados ainda não salvos nesta aba.'
                : 'Há um formulário com alterações não salvas. Tente novamente ou volte ao Turno atual antes de recarregar o aplicativo.'}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={this.handleRetry}
              className="sr-btn-primary text-[13px]"
            >
              <RotateCcw className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Tentar novamente</span>
            </button>

            {this.props.onGoHome && (
              <button
                type="button"
                onClick={this.handleGoHome}
                className="sr-btn-secondary text-[13px]"
              >
                <ArrowLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Voltar ao Turno atual</span>
              </button>
            )}

            <button
              type="button"
              onClick={this.handleReloadRequest}
              className={
                this.state.confirmReload
                  ? 'sr-btn-danger-outline text-[13px]'
                  : 'sr-btn-secondary text-[13px]'
              }
            >
              <RefreshCw className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>
                {this.state.confirmReload
                  ? 'Confirmar recarga'
                  : 'Recarregar aplicativo'}
              </span>
            </button>
          </div>
        </section>
      );
    }
    return this.props.children;
  }
}
