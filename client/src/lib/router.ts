import { useCallback, useEffect, useState } from 'react';

export type AppRoute =
  | { page: 'landing' }
  | { page: 'room'; roomCode: string };

const ROOM_PATH_REGEX = /^\/room\/([^/]+)\/?$/i;

export function parseRoute(pathname: string): AppRoute {
  const match = pathname.match(ROOM_PATH_REGEX);
  if (match && match[1]) {
    try {
      const normalizedCode = decodeURIComponent(match[1]).trim().toUpperCase();
      if (normalizedCode.length > 0) {
        return { page: 'room', roomCode: normalizedCode };
      }
    } catch {
      // Malformed percent-encoding in URL safely falls back to landing
      return { page: 'landing' };
    }
  }
  return { page: 'landing' };
}

export function useAppRouter() {
  const [route, setRoute] = useState<AppRoute>(() =>
    parseRoute(window.location.pathname),
  );

  useEffect(() => {
    const handlePopState = () => {
      setRoute(parseRoute(window.location.pathname));
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, []);

  const navigate = useCallback((path: string, replace = false) => {
    if (replace) {
      window.history.replaceState(null, '', path);
    } else if (window.location.pathname !== path) {
      window.history.pushState(null, '', path);
    }
    setRoute(parseRoute(path));
  }, []);

  return { route, navigate };
}
