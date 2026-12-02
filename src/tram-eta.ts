import { createTramEtaClient } from '@/tram-eta-client';
import { tramEtaPreviewEnabled } from '@/tram-feature';
import { tramEtaTargets } from '@/tram-eta-mapping';

// Shared by route and stop details only. There are no catalogue/Home/nearby subscriptions.
export const tramEtaClient = createTramEtaClient({ enabled: tramEtaPreviewEnabled,
  isAllowed: target => tramEtaTargets(target.stopId).some(t => t.key === target.key && t.locCode === target.locCode && t.direction === target.direction) });
