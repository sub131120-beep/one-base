import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class AppErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || '화면 렌더링 중 오류가 발생했습니다.' };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('One.base UI Boundary:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#080C14] text-[#F1F5F9] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-[#0F1623] border border-[#23324B] rounded-xl p-6 space-y-4">
            <h1 className="text-lg font-semibold">일시적인 오류가 발생했습니다</h1>
            <p className="text-sm text-[#CBD5E1] leading-relaxed break-all">{this.state.message}</p>
            <button
              onClick={() => this.setState({ hasError: false, message: '' })}
              className="px-4 py-2 text-sm font-medium bg-[#F1F5F9] text-[#080C14] rounded-lg hover:bg-white transition-colors"
            >
              다시 시도
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
