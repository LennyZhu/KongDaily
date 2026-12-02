// Source-controlled emergency switches. Existing favorites and pins remain on device.
export const tramFeatureEnabled: boolean = true;
const tramRealtimeEnabled: boolean = true;

export const tramEtaEnabled = tramFeatureEnabled && tramRealtimeEnabled;
export const tramFeatureCapabilities = Object.freeze({ realtimeEta: tramEtaEnabled, automaticEta: tramEtaEnabled });
