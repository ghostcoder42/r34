import * as React from 'react';

/**
 * `value`, held back until it has stopped changing for `delay` ms — so each
 * keystroke of a type-ahead does not become a request of its own.
 */
export function useDebouncedValue<T>(value: T, delay = 300): T {
  const [settled, setSettled] = React.useState(value);

  React.useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);

  return settled;
}
