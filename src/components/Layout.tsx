import React from 'react';
import type { AtlasRoute } from '../state/router';
import { useWorkbench } from '../state/workbenchContext';

interface LayoutProps {
  route: AtlasRoute;
  children: React.ReactNode;
}

export function Layout({ route, children }: LayoutProps) {
  const { wordStyle, toggleWordStyle, stats } = useWorkbench();

  return (
    <div className="app-shell">
      <header className="top-nav">
        <div className="top-nav-inner">
          <a href="#/" className="brand" style={{ textDecoration: 'none' }}>
            <span className="brand-mark">⟨|⟩</span>
            <span>Atlas of FP Groups</span>
          </a>

          <nav className="nav-links" aria-label="Primary navigation">
            <a
              href="#/"
              className={`nav-link ${route.page === 'home' ? 'active' : ''}`}
            >
              Workbench
            </a>
            <a
              href="#/browse/1/2"
              className={`nav-link ${route.page === 'browse' ? 'active' : ''}`}
            >
              Browse
            </a>
            <a
              href="#/stats"
              className={`nav-link ${route.page === 'stats' ? 'active' : ''}`}
            >
              Statistics
            </a>
            <a
              href="#/connect"
              className={`nav-link ${route.page === 'connect' ? 'active' : ''}`}
            >
              Verify &amp; Link
              {stats.localEdges > 0 && (
                <span className="muted" style={{ marginLeft: 4, fontSize: '0.82rem' }}>
                  ({stats.localEdges})
                </span>
              )}
            </a>
            <a
              href="#/docs"
              className={`nav-link ${
                route.page === 'docs' ||
                route.page === 'property' ||
                route.page === 'algorithm'
                  ? 'active'
                  : ''
              }`}
            >
              Docs
            </a>
          </nav>

          <div className="nav-tools">
            <button
              type="button"
              className="btn btn-sm"
              onClick={toggleWordStyle}
              title="Toggle word inverse display style"
            >
              Notation: {wordStyle === 'case' ? 'a²B' : 'a²b⁻¹'}
            </button>
          </div>
        </div>
      </header>

      <div className="site-disclaimer" role="note" aria-label="Site disclaimer">
        <div className="site-disclaimer-inner">
          <strong>Work in progress:</strong> This website is AI-generated and
          under active development. The algorithms computing the invariants have
          not been reviewed or verified, so computed results should be treated as
          provisional rather than authoritative.
        </div>
      </div>

      <main className="main-container">{children}</main>

      <footer className="footer">
        Atlas of Finitely Presented Groups · {stats.totalEdges} verified certificates
        {stats.localEdges > 0 ? ` (${stats.localEdges} local)` : ''}
      </footer>
    </div>
  );
}
