import { useEffect, useState } from 'react';

export type AtlasRoute =
  | { page: 'home' }
  | {
      page: 'browse';
      maxgen?: number;
      partition?: number[];
      locateId?: string;
    }
  | { page: 'stats'; maxgen?: number; partition?: number[]; totalLength?: number }
  | { page: 'group'; id: string }
  | { page: 'class'; id: string }
  | { page: 'iso'; sourceId: string; targetId: string }
  | { page: 'connect'; sourceId?: string; targetId?: string }
  | { page: 'property'; id: string }
  | { page: 'algorithm'; id: string }
  | { page: 'docs' };

export function parseHashRoute(hash: string): AtlasRoute {
  const cleaned = hash.replace(/^#/, '') || '/';
  const [pathPart, queryPart] = cleaned.split('?');
  const params = new URLSearchParams(queryPart ?? '');
  const segments = pathPart.split('/').filter(Boolean);

  if (segments.length === 0) {
    return { page: 'home' };
  }

  if (segments[0] === 'browse') {
    const locateId = params.get('locate') ?? undefined;
    if (segments.length === 1) {
      return { page: 'browse', locateId };
    }
    const maxgen = Math.max(0, Number.parseInt(segments[1] ?? '2', 10) || 2);
    const partStr = segments[2] ?? '4';
    const partition =
      partStr === '0'
        ? []
        : partStr
            .split('-')
            .map((x) => Number.parseInt(x, 10))
            .filter((x) => Number.isFinite(x) && x > 0);
    return { page: 'browse', maxgen, partition, locateId };
  }

  if (segments[0] === 'stats') {
    const rankStr = params.get('rank');
    const partStr = params.get('partition');
    const lenStr = params.get('length');
    return {
      page: 'stats',
      maxgen: rankStr ? Math.max(1, Number.parseInt(rankStr, 10) || 2) : undefined,
      partition: partStr
        ? partStr
            .split('-')
            .map((x) => Number.parseInt(x, 10))
            .filter((x) => Number.isFinite(x) && x > 0)
        : undefined,
      totalLength: lenStr ? Math.max(2, Number.parseInt(lenStr, 10) || 6) : undefined,
    };
  }

  if (segments[0] === 'group' && segments[1]) {
    return { page: 'group', id: decodeURIComponent(segments.slice(1).join('/')) };
  }

  if (segments[0] === 'class' && segments[1]) {
    return { page: 'class', id: decodeURIComponent(segments.slice(1).join('/')) };
  }

  if (segments[0] === 'iso' && segments[1] && segments[2]) {
    return {
      page: 'iso',
      sourceId: decodeURIComponent(segments[1]),
      targetId: decodeURIComponent(segments[2]),
    };
  }

  if (segments[0] === 'property' && segments[1]) {
    return { page: 'property', id: decodeURIComponent(segments[1]) };
  }

  if (segments[0] === 'algorithm' && segments[1]) {
    return { page: 'algorithm', id: decodeURIComponent(segments[1]) };
  }

  if (segments[0] === 'connect' || segments[0] === 'contribute') {
    return {
      page: 'connect',
      sourceId: params.get('source') ?? undefined,
      targetId: params.get('target') ?? undefined,
    };
  }

  if (segments[0] === 'docs') {
    return { page: 'docs' };
  }

  return { page: 'home' };
}

export function buildGroupHref(standardId: string): string {
  return `#/group/${encodeURIComponent(standardId)}`;
}

export function buildClassHref(representativeId: string): string {
  return `#/class/${encodeURIComponent(representativeId)}`;
}

export function buildIsoHref(sourceId: string, targetId: string): string {
  return `#/iso/${encodeURIComponent(sourceId)}/${encodeURIComponent(targetId)}`;
}

export function buildPropertyHref(propertyId: string): string {
  return `#/property/${encodeURIComponent(propertyId)}`;
}

export function buildAlgorithmHref(algorithmId: string): string {
  return `#/algorithm/${encodeURIComponent(algorithmId)}`;
}

export function buildBrowseHref(
  maxgen: number,
  partition: readonly number[],
  opts?: { locate?: string }
): string {
  const partStr = partition.length === 0 ? '0' : partition.join('-');
  const params = new URLSearchParams();
  if (opts?.locate) params.set('locate', opts.locate);
  const qs = params.toString();
  return `#/browse/${maxgen}/${partStr}${qs ? `?${qs}` : ''}`;
}

export function buildStatsHref(opts?: {
  maxgen?: number;
  partition?: readonly number[];
  totalLength?: number;
}): string {
  const params = new URLSearchParams();
  if (opts?.totalLength) params.set('length', String(opts.totalLength));
  if (opts?.maxgen) params.set('rank', String(opts.maxgen));
  if (opts?.partition && opts.partition.length > 0) {
    params.set('partition', opts.partition.join('-'));
  }
  const qs = params.toString();
  return `#/stats${qs ? `?${qs}` : ''}`;
}

export function buildConnectHref(sourceId?: string, targetId?: string): string {
  const params = new URLSearchParams();
  if (sourceId) params.set('source', sourceId);
  if (targetId) params.set('target', targetId);
  const qs = params.toString();
  return `#/contribute${qs ? `?${qs}` : ''}`;
}

export function navigateTo(href: string): void {
  window.location.hash = href.startsWith('#') ? href : `#${href}`;
}

export function useHashRoute(): AtlasRoute {
  const [route, setRoute] = useState<AtlasRoute>(() =>
    parseHashRoute(window.location.hash)
  );

  useEffect(() => {
    const onHashChange = () => {
      setRoute(parseHashRoute(window.location.hash));
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  return route;
}
