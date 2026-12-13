import { Component, ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, RefreshCw, RotateCcw } from 'lucide-react';
import {
  forceChunkRecoveryReload,
  isChunkLoadError,
  isStaleReactHookMismatchError,
  triggerGuardedPageReload,
} from '../../utils/lazyWithRetry';

interface WorkspaceTabErrorBoundaryProps {
  resetKey: string;
  children: ReactNode;
  onReturnToRegister?: () => void;
}

interface WorkspaceTabErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
  retryNonce: number;
}

/**
 * Isolates workspace tab chunk/render errors inside `<main>` so a transient
 * dynamic-import failure on a secondary tab (e.g. Customers or Analytics)
 * never crashes the POS header, navigation, or checkout register.
 */
export class WorkspaceTabErrorBoundary extends Component<
  WorkspaceTabErrorBoundaryProps,
  WorkspaceTabErrorBoundaryState
> {
  public state: WorkspaceTabErrorBoundaryState = {
    hasError: false,
    error: null,
    retryNonce: 0,
  };

  public static getDerivedStateFromError(
    error: Error
  ): Partial<WorkspaceTabErrorBoundaryState> {
    return { hasError: true, error };
  }

  public componentDidUpdate(prevProps: WorkspaceTabErrorBoundaryProps) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({ hasError: false, error: null });
    }
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    if (
      typeof window !== 'undefined' &&
      (isChunkLoadError(error) || isStaleReactHookMismatchError(error))
    ) {
      if (triggerGuardedPageReload(error?.message || error)) {
        return;
      }
    }
    console.warn(
      '[SokoPoS WorkspaceTabErrorBoundary] Isolated tab error:',
      error?.message || error,
      errorInfo
    );
  }

  private handleRetryModule = () => {
    if (
      isChunkLoadError(this.state.error) ||
      isStaleReactHookMismatchError(this.state.error)
    ) {
      forceChunkRecoveryReload();
      return;
    }
    this.setState((prev) => ({
      hasError: false,
      error: null,
      retryNonce: prev.retryNonce + 1,
    }));
  };

  private handleReloadTerminal = () => {
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  public render() {
    if (this.state.hasError) {
      const isChunk = isChunkLoadError(this.state.error);
      return (
        <div className="flex-1 flex items-center justify-center p-6 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
          <div className="max-w-md w-full rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-sm text-center">
            <div className="w-11 h-11 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-500 flex items-center justify-center mx-auto mb-3">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              {isChunk ? 'Module Connection Interrupted' : 'Unable to Render Workspace View'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">
              {isChunk
                ? 'This module could not finish downloading over the current connection. Retry loading it or reload the terminal.'
                : this.state.error?.message || 'An unexpected error occurred in this tab.'}
            </p>
            <div className="mt-5 flex flex-col sm:flex-row gap-2.5 justify-center">
              <button
                type="button"
                onClick={this.handleRetryModule}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Retry Module
              </button>
              <button
                type="button"
                onClick={this.handleReloadTerminal}
                className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Reload Terminal
              </button>
            </div>
            {this.props.onReturnToRegister && (
              <button
                type="button"
                onClick={this.props.onReturnToRegister}
                className="mt-3 text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
              >
                Return to POS Register
              </button>
            )}
          </div>
        </div>
      );
    }

    return <div key={this.state.retryNonce} className="flex-1 flex min-w-0 min-h-0">{this.props.children}</div>;
  }
}
