import { tdOperators, tdPier } from '@/td-ferries';
import type { FerryRoute } from '@/ferry-data';
import { hkkfPierDisplayName } from '@/hkkf-data';
import { foldSearchText } from '@/search-normalization';

export type HkkfSearchState = { status: 'loading' } | { status: 'failed' }
  | { status: 'ready'; partial?: boolean; pending?: boolean; routes: readonly FerryRoute[] };

export function hkkfSearchText(value: string) {
  return foldSearchText(value)
    .replace(/渡轮码头/g, '码头')
    .replace(/[\s\p{P}\p{S}]+/gu, '');
}

export function matchHkkfRoutes(routes: readonly FerryRoute[], input: string) {
  if (!input.trim()) return routes;
  const term = hkkfSearchText(input);
  if (!term) return [];
  return routes.filter(({ name, directions, operatorId }) => {
    const names = Object.values(name);
    if (operatorId !== 'hkkf') names.push(...Object.values(tdOperators[operatorId]));
    for (const direction of directions) {
      names.push(...Object.values(direction.name));
      for (const id of [direction.originPierId, direction.destinationPierId]) {
        const pier = operatorId === 'hkkf' ? hkkfPierDisplayName(id) : tdPier(id)?.name;
        if (pier) names.push(...Object.values(pier));
      }
    }
    return names.some((name) => hkkfSearchText(name).includes(term));
  });
}
