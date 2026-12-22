import { MotionConfig } from 'framer-motion';
import { lazy, Suspense, useEffect } from 'react';
import { Toasts } from './components/ui.tsx';
import { useT } from './lib/i18n.ts';
import { connect, useStore } from './lib/net.ts';
import { usePrefs } from './lib/prefs.ts';
import { go, usePath } from './lib/router.ts';
import { Create, Games, Join, Landing, Profile } from './screens/Entry.tsx';
import { RoomScreen } from './screens/Room.tsx';

const Admin = lazy(() => import('./screens/Admin.tsx'));

function Loading() {
  const t = useT();
  return <div className="screen items-center justify-center text-xl font-bold">{t('loading')}</div>;
}

function Page() {
  const path = usePath();
  const { room, restoring } = useStore();
  const inRoom = path === '/room';
  useEffect(() => { if (inRoom && !room && !restoring) go('/', true); }, [inRoom, room, restoring]);

  if (path === '/admin') return <Suspense fallback={<Loading />}><Admin /></Suspense>;
  if (inRoom) return room ? <RoomScreen room={room} /> : <Loading />;
  if (path === '/games') return <Games />;
  if (path === '/create') return <Create />;
  if (path === '/profile') return <Profile />;
  const code = /^\/join(?:\/([A-Za-z0-9]{6}))?\/?$/.exec(path);
  if (code) return <Join initialCode={code[1]?.toUpperCase() ?? ''} />;
  return <Landing />;
}

export function App() {
  const { lang } = usePrefs();
  useEffect(connect, []);
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  return (
    <MotionConfig reducedMotion="user">
      <Page />
      <Toasts />
    </MotionConfig>
  );
}
