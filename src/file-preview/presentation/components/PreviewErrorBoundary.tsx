import { Component, type ReactNode } from "react";

interface PreviewErrorBoundaryProps {
  fallback: ReactNode;
  children: ReactNode;
}

/** Without it, an error while drawing one preview would take down the whole window. */
export class PreviewErrorBoundary extends Component<PreviewErrorBoundaryProps, { hasFailed: boolean }> {
  state = { hasFailed: false };

  static getDerivedStateFromError() {
    return { hasFailed: true };
  }

  render() {
    return this.state.hasFailed ? this.props.fallback : this.props.children;
  }
}
