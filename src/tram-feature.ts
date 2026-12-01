// Production stays closed pending the agreed ETA implementation and release acceptance.
// Only a development bundle can opt into static UI acceptance; never a user setting.
export const tramFeatureEnabled: boolean = typeof __DEV__ !== 'undefined' && __DEV__
  && process.env.NODE_ENV !== 'production' && process.env.EXPO_PUBLIC_TRAM_PREVIEW === '1';
