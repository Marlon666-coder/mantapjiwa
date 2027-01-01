import { useEffect } from 'react';
import { Loader2 } from 'lucide-react';
import type { AppStore } from '../app/AppStore';
import { useStore } from './useStore';
import { MainMenu } from './screens/MainMenu';
import { QuickMatch } from './screens/QuickMatch';
import { MatchScreen } from './screens/MatchScreen';
import { Result } from './screens/Result';
import { TeamSelect } from './screens/TeamManagement';
import { Settings } from './screens/Settings';
import { Statistics, Profile } from './screens/Misc';
import { StadiumViewer } from './screens/StadiumViewer';
import { Training } from './screens/Training';
import { TournamentSetup, TournamentHub } from './screens/TournamentScreens';
import { CareerSetup, CareerHub } from './screens/CareerScreens';

export function App({ app }: { app: AppStore }) {
  const st = useStore(app.state);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && st.screen !== 'menu' && st.screen !== 'match' && st.screen !== 'result') {
        app.go('menu');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [app, st.screen]);

  if (st.screen === 'loading') {
    return (
      <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', background: 'var(--bg)' }}>
        <div style={{ textAlign: 'center' }}>
          <h1 style={{ fontSize: 'clamp(40px, 9vw, 80px)' }}>
            PROJECT <span style={{ color: 'var(--accent)' }}>STADIUM</span>
          </h1>
          <div style={{ marginTop: 20, display: 'flex', alignItems: 'center', gap: 10, justifyContent: 'center', color: 'var(--muted)' }}>
            <Loader2 className="spin" size={20} />
            {st.loadingLabel}…
          </div>
        </div>
      </div>
    );
  }

  switch (st.screen) {
    case 'menu':
      return <MainMenu app={app} />;
    case 'quickMatch':
      return <QuickMatch app={app} />;
    case 'match':
      return <MatchScreen app={app} />;
    case 'result':
      return <Result app={app} />;
    case 'teamSelect':
    case 'teamManagement':
      return <TeamSelect app={app} />;
    case 'settings':
      return <Settings app={app} />;
    case 'statistics':
      return <Statistics app={app} />;
    case 'profile':
      return <Profile app={app} />;
    case 'stadiumViewer':
      return <StadiumViewer app={app} />;
    case 'training':
      return <Training app={app} />;
    case 'tournamentSetup':
      return <TournamentSetup app={app} />;
    case 'tournamentHub':
      return <TournamentHub app={app} />;
    case 'careerSetup':
      return <CareerSetup app={app} />;
    case 'careerHub':
      return <CareerHub app={app} />;
    default:
      return <MainMenu app={app} />;
  }
}
