import { useEffect, useState } from 'react';
import { api } from '../services/api';
import { useDebouncedValue } from './useDebouncedValue';

export function usePagedQuery(path, extraParams) {
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState('');
  const debounced = useDebouncedValue(query, 300);
  const extraKey = JSON.stringify(extraParams ?? {});
  const identity = `${path}|${debounced}|${extraKey}`;
  const [prevIdentity, setPrevIdentity] = useState(identity);
  const [reloadKey, setReloadKey] = useState(0);
  const [result, setResult] = useState({ data: [], page: 1, limit: 20, total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  if (prevIdentity !== identity) {
    setPrevIdentity(identity);
    setPage(1);
  }

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams();
    params.set('page', String(page));
    params.set('limit', '20');
    if (debounced.trim()) params.set('q', debounced.trim());
    for (const [key, value] of Object.entries(JSON.parse(extraKey))) {
      if (value) params.set(key, String(value));
    }

    setLoading(true);
    api(`${path}?${params.toString()}`, { signal: controller.signal })
      .then((body) => {
        if (controller.signal.aborted) return;
        setResult(body);
        setError('');
      })
      .catch((err) => {
        if (err.name === 'AbortError' || controller.signal.aborted) return;
        setError(err.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [path, page, debounced, extraKey, reloadKey]);

  return {
    ...result,
    loading,
    error,
    page,
    setPage,
    query,
    setQuery,
    reload: () => setReloadKey((value) => value + 1),
  };
}
