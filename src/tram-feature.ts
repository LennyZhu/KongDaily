// Production stays closed pending the agreed ETA implementation and release acceptance.
// Only a development bundle can opt into static UI acceptance; never a user setting.
export const tramFeatureEnabled: boolean = typeof __DEV__ !== 'undefined' && __DEV__
  && process.env.NODE_ENV !== 'production' && process.env.EXPO_PUBLIC_TRAM_PREVIEW === '1';

// A separate opt-in for controlled manual queries. Neither flag can enable a production bundle.
export const tramEtaPreviewEnabled: boolean = tramFeatureEnabled
  && process.env.EXPO_PUBLIC_TRAM_ETA_PREVIEW === '1';
export const tramPreviewCapabilities = Object.freeze({ realtimeEta: tramEtaPreviewEnabled, automaticEta: false });
