import { useEffect, useRef, useState } from 'react';

const POLL_MS = 1000;

/**
 * Whether private details may be shown right now. While `active` is true it reads
 * `check` at once and then every second; the interval is cleared when inactive or unmounted.
 */
export function useLivePrivacy(active: boolean, check: () => boolean): boolean {
  const [canShare, setCanShare] = useState(true);
  // Latest check in a ref: a new callback identity must not restart the interval
  const checkRef = useRef(check);
  checkRef.current = check;
  useEffect(() => {
    if (!active) return;
    setCanShare(checkRef.current());
    const timer = setInterval(() => setCanShare(checkRef.current()), POLL_MS);
    return () => clearInterval(timer);
  }, [active]);
  return canShare;
}
