import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { StandardizationResult } from '../math/representation/contracts';
import type { GraphStats, GraphStore } from '../storage/graphStore';
import { defaultGraphStore } from '../storage/staticJsonStore';

export interface StandardizedCarryover {
  rawInput: string;
  result: StandardizationResult;
}

interface WorkbenchContextValue {
  store: GraphStore;
  storeReady: boolean;
  graphVersion: number;
  stats: GraphStats;
  bumpGraphVersion: () => void;
  wordStyle: 'case' | 'inverse';
  toggleWordStyle: () => void;
  lastStandardized: StandardizedCarryover | null;
  setLastStandardized: (item: StandardizedCarryover | null) => void;
  recentIds: string[];
  recordRecentId: (id: string) => void;
}

const WorkbenchContext = createContext<WorkbenchContextValue | null>(null);

export function WorkbenchProvider({ children }: { children: React.ReactNode }) {
  const [storeReady, setStoreReady] = useState(false);
  const [graphVersion, setGraphVersion] = useState(0);
  const [wordStyle, setWordStyle] = useState<'case' | 'inverse'>('case');
  const [lastStandardized, setLastStandardized] = useState<StandardizedCarryover | null>(
    null
  );
  const [recentIds, setRecentIds] = useState<string[]>([]);
  const [stats, setStats] = useState<GraphStats>({
    totalEdges: 0,
    staticEdges: 0,
    localEdges: 0,
    knownPresentations: 0,
    nonTrivialClasses: 0,
  });

  useEffect(() => {
    let active = true;
    defaultGraphStore.load().then(() => {
      if (!active) return;
      setStats(defaultGraphStore.getStats());
      setStoreReady(true);
      setGraphVersion((v) => v + 1);
    });
    return () => {
      active = false;
    };
  }, []);

  const bumpGraphVersion = useCallback(() => {
    setGraphVersion((v) => v + 1);
    setStats(defaultGraphStore.getStats());
  }, []);

  const toggleWordStyle = useCallback(() => {
    setWordStyle((s) => (s === 'case' ? 'inverse' : 'case'));
  }, []);

  const recordRecentId = useCallback((id: string) => {
    setRecentIds((prev) => {
      const next = [id, ...prev.filter((x) => x !== id)];
      return next.slice(0, 8);
    });
  }, []);

  return (
    <WorkbenchContext.Provider
      value={{
        store: defaultGraphStore,
        storeReady,
        graphVersion,
        stats,
        bumpGraphVersion,
        wordStyle,
        toggleWordStyle,
        lastStandardized,
        setLastStandardized,
        recentIds,
        recordRecentId,
      }}
    >
      {children}
    </WorkbenchContext.Provider>
  );
}

export function useWorkbench(): WorkbenchContextValue {
  const ctx = useContext(WorkbenchContext);
  if (!ctx) throw new Error('useWorkbench must be used inside WorkbenchProvider');
  return ctx;
}
