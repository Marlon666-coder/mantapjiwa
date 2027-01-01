import {
  Award,
  BarChart3,
  Briefcase,
  Dumbbell,
  Gamepad2,
  Settings as SettingsIcon,
  Shield,
  Trophy,
  User,
  Users,
  Building2,
  Zap,
} from 'lucide-react';
import type { ReactNode } from 'react';
import type { AppStore, Screen } from '../../app/AppStore';
import { useStore } from '../useStore';
import { MenuBackground } from '../components/MenuBackground';
import { Crest } from '../components/Crest';

interface Tile {
  screen: Screen;
  label: string;
  desc: string;
  icon: ReactNode;
  status?: 'new' | 'beta';
  big?: boolean;
}

export function MainMenu({ app }: { app: AppStore }) {
  const st = useStore(app.state);
  const save = app.save.get();
  const fav = save.favoriteTeamId ? app.team(save.favoriteTeamId) : app.allTeams()[0];
  const accent = fav?.kits.home.accent ?? '#2ee6a6';

  const tiles: Tile[] = [
    { screen: 'quickMatch', label: 'Quick Match', desc: 'Jump straight into a game', icon: <Zap size={26} />, big: true },
    { screen: 'tournamentSetup', label: 'Tournament', desc: 'Cups, groups & knockouts', icon: <Trophy size={24} /> },
    { screen: 'careerSetup', label: 'Career', desc: 'Manage a club across seasons', icon: <Briefcase size={24} /> },
    { screen: 'training', label: 'Training', desc: 'Drills & free play', icon: <Dumbbell size={24} /> },
    { screen: 'teamSelect', label: 'Team Management', desc: 'Formations, lineups, tactics', icon: <Users size={24} /> },
    { screen: 'stadiumViewer', label: 'Stadium', desc: 'Explore the arenas', icon: <Building2 size={24} /> },
    { screen: 'statistics', label: 'Statistics', desc: 'Records & history', icon: <BarChart3 size={24} /> },
    { screen: 'settings', label: 'Settings', desc: 'Controls, audio, graphics', icon: <SettingsIcon size={24} /> },
    { screen: 'profile', label: 'Profile', desc: 'Your manager & favourites', icon: <User size={24} /> },
  ];

  const start = async (screen: Screen) => {
    if (!app.audio.isStarted) {
      await app.audio.start();
      app.audio.setSettings(app.settings.audio);
    }
    app.go(screen);
  };

  return (
    <div style={{ position: 'absolute', inset: 0, overflow: 'hidden' }}>
      <MenuBackground accent={accent} reduceMotion={save.settings.reduceMotion} />
      <div
        className="scroll"
        style={{
          position: 'relative',
          zIndex: 1,
          height: '100%',
          padding: 'calc(var(--sat) + 28px) clamp(18px, 5vw, 64px) calc(var(--sab) + 28px)',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        <header style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 20, flexWrap: 'wrap', marginBottom: 'clamp(18px, 4vh, 48px)' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, color: accent, letterSpacing: '0.35em', fontFamily: 'var(--head)', fontSize: 13 }}>
              <Shield size={16} /> EA-STYLE FOOTBALL
            </div>
            <h1 style={{ fontSize: 'clamp(44px, 8vw, 92px)', lineHeight: 0.92, marginTop: 4, textShadow: '0 4px 30px rgba(0,0,0,0.6)' }}>
              PROJECT
              <br />
              <span style={{ color: accent }}>STADIUM</span>
            </h1>
            <div style={{ color: 'var(--muted)', marginTop: 8, fontSize: 14 }}>
              Welcome back, <strong style={{ color: 'var(--text)' }}>{save.profileName}</strong>
              {save.stats.played > 0 && (
                <span> · {save.stats.wins}W {save.stats.draws}D {save.stats.losses}L</span>
              )}
            </div>
          </div>
          {fav && (
            <button onClick={() => start('profile')} style={{ display: 'flex', alignItems: 'center', gap: 12, background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 14, padding: '12px 18px' }}>
              <Crest crest={fav.crest} size={44} />
              <div style={{ textAlign: 'left' }}>
                <div style={{ fontSize: 11, color: 'var(--muted)', letterSpacing: '0.1em' }}>FAVOURITE CLUB</div>
                <div style={{ fontFamily: 'var(--head)', fontSize: 20 }}>{fav.name}</div>
              </div>
            </button>
          )}
        </header>

        <div
          style={{
            display: 'grid',
            gap: 14,
            gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 240px), 1fr))',
            alignContent: 'start',
          }}
        >
          {tiles.map((t) => (
            <button
              key={t.screen}
              onClick={() => start(t.screen)}
              className="fade-in"
              style={{
                textAlign: 'left',
                gridColumn: t.big ? 'span 2' : undefined,
                minHeight: t.big ? 150 : 112,
                background: t.big ? `linear-gradient(135deg, ${hexA(accent, 0.22)}, var(--panel))` : 'var(--panel)',
                border: `1px solid ${t.big ? hexA(accent, 0.5) : 'var(--border)'}`,
                borderRadius: 16,
                padding: 18,
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                position: 'relative',
                overflow: 'hidden',
                transition: 'transform 0.14s ease, border-color 0.14s ease',
              }}
              onPointerOver={(e) => ((e.currentTarget as HTMLElement).style.transform = 'translateY(-3px)')}
              onPointerOut={(e) => ((e.currentTarget as HTMLElement).style.transform = '')}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, color: t.big ? accent : 'var(--text)' }}>
                <span
                  style={{
                    width: 46,
                    height: 46,
                    borderRadius: 12,
                    background: t.big ? hexA(accent, 0.25) : 'rgba(255,255,255,0.06)',
                    display: 'grid',
                    placeItems: 'center',
                  }}
                >
                  {t.icon}
                </span>
                {t.big && <Gamepad2 size={20} style={{ marginLeft: 'auto', opacity: 0.6 }} />}
              </div>
              <div>
                <div style={{ fontFamily: 'var(--head)', fontSize: t.big ? 30 : 22, letterSpacing: '0.02em' }}>{t.label}</div>
                <div style={{ color: 'var(--muted)', fontSize: 13, marginTop: 2 }}>{t.desc}</div>
              </div>
              {(save.career && t.screen === 'careerSetup') || (save.tournament && t.screen === 'tournamentSetup') ? (
                <span style={{ position: 'absolute', top: 14, right: 14, fontSize: 11, color: accent, border: `1px solid ${hexA(accent, 0.5)}`, borderRadius: 20, padding: '2px 10px', fontFamily: 'var(--head)' }}>
                  <Award size={11} style={{ verticalAlign: '-1px' }} /> IN PROGRESS
                </span>
              ) : null}
            </button>
          ))}
        </div>

        <footer style={{ marginTop: 'auto', paddingTop: 24, color: 'var(--dim)', fontSize: 12, display: 'flex', gap: 16, flexWrap: 'wrap' }}>
          <span>Original fictional clubs & players · no real licences used</span>
          <span style={{ marginLeft: 'auto' }}>v{st.ready ? '0.1.0' : '…'} · Three.js + Rapier</span>
        </footer>
      </div>
    </div>
  );
}

function hexA(hex: string, a: number): string {
  const v = parseInt(hex.replace('#', ''), 16);
  return `rgba(${(v >> 16) & 255}, ${(v >> 8) & 255}, ${v & 255}, ${a})`;
}
