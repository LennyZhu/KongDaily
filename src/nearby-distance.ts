/** Nearby transport only. No persistence across a cold process start. */
export const nearbyDistancePresets = [200, 400, 800, 1500] as const;
export const nearbyDefaultDistance = 200;
export const nearbyMaximumDistance = 3000;
export const nearbyDistanceStep = 50;
export function validNearbyDistance(value: number) {
  return Number.isFinite(value) && value >= 0 && value <= nearbyMaximumDistance;
}
export function customNearbyDistance(value: number) {
  return Math.round(Math.max(0, Math.min(nearbyMaximumDistance, Number.isFinite(value) ? value : 0)) / nearbyDistanceStep) * nearbyDistanceStep;
}
