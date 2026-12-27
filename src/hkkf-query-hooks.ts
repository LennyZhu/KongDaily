import { tdRoutes } from '@/td-ferries';
import { useMemo } from 'react';

import { useGmbQuery } from '@/gmb-query-hooks';
import { hkkfPreviewClient } from '@/hkkf-preview';
import type { HkkfSearchState } from '@/hkkf-search';

async function readRoutes(signal: AbortSignal) {
  return hkkfPreviewClient?.readRoutes(signal);
}

export function useHkkfRoutes(enabled: boolean) {
  const active = enabled && !!hkkfPreviewClient;
  const { result, retry } = useGmbQuery(readRoutes, active);
  const state = useMemo<HkkfSearchState | undefined>(() => {
    if (!active) return;
    if (!result) return { status: 'ready', routes: tdRoutes, pending: true };
    return result.payload.kind === 'ready' ? { status: 'ready', routes: [...result.payload.data, ...tdRoutes] } : { status: 'ready', routes: tdRoutes, partial: true };
  }, [active, result]);
  return { state, retry };
}
