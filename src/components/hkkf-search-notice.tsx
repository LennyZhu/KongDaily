import { GmbFeedback } from '@/components/gmb-status';
import type { HkkfSearchState } from '@/hkkf-search';
import { useLanguage } from '@/language';

export function HkkfSearchNotice({ state, retry }: { state?: HkkfSearchState; retry: () => void }) {
  const { copy: { ferry } } = useLanguage();
  if (state?.status === 'loading' || (state?.status === 'ready' && state.pending)) return <GmbFeedback text={ferry.loading} busy />;
  if (state?.status === 'failed' || (state?.status === 'ready' && state.partial)) return <GmbFeedback text={ferry.searchFailed} onRetry={retry} />;
  return null;
}
