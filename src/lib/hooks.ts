import { useCallback, useEffect, useRef, useState } from 'react';
import { useWindowDimensions } from 'react-native';

export type Async<T> = { data: T | undefined; error: Error | null; loading: boolean; reload: () => void };

/**
 * Runs `fn` whenever `deps` change and keeps the latest result. Results of
 * superseded calls are dropped, so fast typing never shows stale results.
 *
 * While a new request runs, `data` is still the last answer, which suits a list
 * being refined. With `fresh`, it is empty until the answer for the current
 * `deps` arrives: use it where the old answer would be wrong under the new
 * heading, such as a price for other dates.
 */
export function useAsync<T>(fn: () => Promise<T>, deps: (string | number | boolean | null | undefined)[], { fresh = false } = {}): Async<T> {
  const key = JSON.stringify(deps);
  const [answered, setAnswered] = useState<string | null>(null);
  const [data, setData] = useState<T>();
  const [error, setError] = useState<Error | null>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  const seq = useRef(0);

  useEffect(() => {
    const mine = ++seq.current;
    // Marking the new request as loading is exactly what this effect is for.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    fn().then(
      (d) => {
        if (mine !== seq.current) return;
        setData(d);
        setAnswered(key);
        setError(null);
        setLoading(false);
      },
      (e: Error) => {
        if (mine !== seq.current) return;
        if (fresh) setData(undefined);
        setError(e);
        setAnswered(key);
        setLoading(false);
      },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  if (fresh && answered !== key) return { data: undefined, error: null, loading: true, reload };
  return { data, error, loading, reload };
}

/** A value that settles `ms` after the last change (for search-as-you-type). */
export function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/** Layout breakpoints: phone < 720 ≤ tablet < 1024 ≤ desktop. */
export function useLayout() {
  const { width } = useWindowDimensions();
  return { width, wide: width >= 720, desktop: width >= 1024 };
}
