import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props { children: ReactNode }
interface State { err: Error | null }

export class ErrorBoundary extends Component<Props, State> {
  state: State = { err: null };
  static getDerivedStateFromError(err: Error): State { return { err }; }
  componentDidCatch(err: Error, info: ErrorInfo) { console.error(err, info.componentStack); }
  render() {
    if (!this.state.err) return this.props.children;
    return (
      <div className="empty" role="alert">
        <p>Something went wrong and this view could not be shown.</p>
        <p className="muted small">{this.state.err.message}</p>
        <div className="hero-actions">
          <button className="btn" onClick={() => this.setState({ err: null })}>Try again</button>
          <a className="btn" href="#/">Back to collections</a>
        </div>
      </div>
    );
  }
}
