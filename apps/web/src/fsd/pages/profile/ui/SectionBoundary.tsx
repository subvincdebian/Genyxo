"use client";

import { Component, type ReactNode } from "react";
import { State } from "./account-ui";

type Props = Readonly<{ children: ReactNode }>;

export class SectionBoundary extends Component<Props, { error: Error | null }> {
  state = { error: null };

  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <State
        error={this.state.error}
        retry={() => this.setState({ error: null })}
      />
    );
  }
}
