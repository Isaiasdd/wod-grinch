import { lazy, Suspense, useEffect, useState } from 'react';
import { AthleteApp } from './components/AthleteApp';
import type { EventMode } from './types/publicApi';

// Strictly lazy-loaded chunks so public athlete/TV clients never download Admin code
const TvBoard = lazy(() => import('./components/TvBoard'));
const AdminPanel = lazy(() => import('./components/AdminPanel'));

type AppRoute = 'athlete' | 'tv' | 'admin';

function parseLocation(): { route: AppRoute; mode: EventMode } {
  if (typeof window === 'undefined') return { route: 'athlete', mode: 'live' };
  const hash = window.location.hash.toLowerCase();
  const pathname = window.location.pathname.toLowerCase();
  const search = window.location.search.toLowerCase();

  const isRehearsal =
    search.includes('mode=rehearsal') || hash.includes('mode=rehearsal');
  const mode: EventMode = isRehearsal ? 'rehearsal' : 'live';

  if (hash.startsWith('#/admin') || hash === '#admin' || /\/admin\/?$/.test(pathname)) {
    return { route: 'admin', mode };
  }
  if (
    hash.startsWith('#/tv') ||
    hash === '#tv' ||
    hash.startsWith('#/ranking') ||
    hash === '#ranking' ||
    /\/(tv|ranking)\/?$/.test(pathname)
  ) {
    return { route: 'tv', mode };
  }
  return { route: 'athlete', mode };
}

export function App() {
  const [loc, setLoc] = useState<{ route: AppRoute; mode: EventMode }>(() => parseLocation());

  useEffect(() => {
    const onChange = () => setLoc(parseLocation());
    window.addEventListener('hashchange', onChange);
    window.addEventListener('popstate', onChange);
    return () => {
      window.removeEventListener('hashchange', onChange);
      window.removeEventListener('popstate', onChange);
    };
  }, []);

  if (loc.route === 'admin') {
    return (
      <Suspense
        fallback={
          <div className="echo-christmas-bg flex min-h-dvh items-center justify-center font-display text-3xl font-extrabold text-[#FFD130]">
            Carregando Painel do Coach…
          </div>
        }
      >
        <AdminPanel
          initialMode={loc.mode}
          onModeChange={(nextMode) => setLoc((prev) => ({ ...prev, mode: nextMode }))}
        />
      </Suspense>
    );
  }

  if (loc.route === 'tv') {
    return (
      <Suspense
        fallback={
          <div className="echo-christmas-bg flex min-h-dvh items-center justify-center font-display text-3xl font-extrabold text-[#FFD130]">
            Carregando Painel TV…
          </div>
        }
      >
        <TvBoard mode={loc.mode} />
      </Suspense>
    );
  }

  return <AthleteApp mode={loc.mode} />;
}

export default App;
