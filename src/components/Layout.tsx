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
              Home
            </a>
            <a
              href="#/browse"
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
              href="#/contribute"
              className={`nav-link ${route.page === 'connect' ? 'active' : ''}`}
            >
              Contribute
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

      {route.page !== 'home' && (
        <div className="site-disclaimer" role="note" aria-label="Site disclaimer">
          <div className="site-disclaimer-inner">
            <strong>Provisional:</strong> AI-generated atlas under active
            development. The enumeration algorithm has been reviewed but not
            formally verified; invariant algorithms are unreviewed and
            provisional.
          </div>
        </div>
      )}

      <main className="main-container">{children}</main>

      <footer className="footer">
        Atlas of Finitely Presented Groups · {stats.totalEdges} verified certificates
        {stats.localEdges > 0 ? ` (${stats.localEdges} local)` : ''}
      </footer>
    </div>
  );
}
