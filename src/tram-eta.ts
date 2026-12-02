import { createTramEtaClient } from '@/tram-eta-client';
import { tramEtaEnabled } from '@/tram-feature';
import { tramEtaTargets } from '@/tram-eta-mapping';

// Shared by selected details and pinned Home cards. Catalogue and nearby lists never query ETA.
export const tramEtaClient = createTramEtaClient({ enabled: tramEtaEnabled,
  isAllowed: target => tramEtaTargets(target.stopId).some(t => t.key === target.key && t.locCode === target.locCode && t.direction === target.direction) });
