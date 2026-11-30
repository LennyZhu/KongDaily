import { createHkkfClient } from '@/hkkf-client';

// User-approved production enablement, 2026-11-30. This is not operator written authorization.
// Build-time emergency stop, never exposed as a user setting. Legacy PREVIEW values are ignored.
export const hkkfEnabled = process.env.EXPO_PUBLIC_HKKF_DISABLED !== '1';
// Keep the existing internal names so old favorite/navigation consumers retain their identities.
export const hkkfPreviewEnabled = hkkfEnabled;
export const hkkfPreviewClient = hkkfPreviewEnabled ? createHkkfClient({ enabled: true }) : undefined;
