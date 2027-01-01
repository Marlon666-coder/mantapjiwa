import { useState } from 'react';
import type { AppStore } from '../../app/AppStore';
import type { MatchConfig } from '../../sim/types';
import { Button, Panel } from '../components/ui';
import { Crest } from '../components/Crest';
import { Screen, TeamPicker } from './QuickMatch';

type Drill = 'freeplay' | 'shooting' | 'passing' | 'dribbling' | 'keeper';

const DRILLS: { id: Drill; label: string; desc: string }[] = [
  { id: 'freeplay', label: 'Free Play', desc: 'An empty pitch — roam with the ball and try every control.' },
  { id: 'shooting', label: 'Shooting', desc: 'Attack a defended goal and practise finishing.' },
  { id: 'passing', label: 'Passing & Movement', desc: 'Keep possession against a light press.' },
  { id: 'dribbling', label: 'Dribbling', desc: 'Beat defenders with skill moves in tight spaces.' },
  { id: 'keeper', label: 'Shooting vs Keeper', desc: 'One-on-ones against the goalkeeper.' },
];

export function Training({ app }: { app: AppStore }) {
  const [teamId, setTeamId] = useState(app.save.get().favoriteTeamId ?? app.allTeams()[0].id);
  const [picking, setPicking] = useState(false);
  const team = app.team(teamId)!;

  const startDrill = async (drill: Drill) => {
    if (!app.audio.isStarted) await app.audio.start();
    app.audio.setSettings(app.settings.audio);
    const opponentId = app.allTeams().find((t) => t.id !== teamId)!.id;
    const config: MatchConfig = {
      home: team,
      away: app.team(opponentId)!,
      homeKit: app.teamKitChoice(teamId),
      awayKit: 'away',
      humanSide: 0,
      difficulty: drill === 'keeper' ? 'professional' : 'amateur',
      halfMinutes: 3,
      stadiumId: 'training-ground',
      timeOfDay: 'day',
      mode: 'training',
      knockout: false,
      offside: false,
      injuries: false,
      cards: false,
      skipIntro: true,
      competition: 'Training',
      seed: Math.floor(Math.random() * 1e9),
    };
    app.startMatch({ config, returnTo: 'training', title: `Training · ${DRILLS.find((d) => d.id === drill)!.label}` });
  };

  return (
    <Screen
      title="Training"
      app={app}
      right={
        <button onClick={() => setPicking(true)} style={{ display: 'flex', alignItems: 'center', gap: 8, background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 10, padding: '6px 12px' }}>
          <Crest crest={team.crest} size={28} />
          <span style={{ fontFamily: 'var(--head)', fontSize: 16 }}>{team.shortName}</span>
        </button>
      }
    >
      {picking && <TeamPicker app={app} current={teamId} onSelect={(id) => { setTeamId(id); setPicking(false); }} onClose={() => setPicking(false)} />}
      <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))' }}>
        {DRILLS.map((d) => (
          <Panel key={d.id} style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <h3 style={{ fontSize: 22 }}>{d.label}</h3>
            <p style={{ color: 'var(--muted)', fontSize: 13, flex: 1 }}>{d.desc}</p>
            <Button variant="primary" onClick={() => startDrill(d.id)}>Start</Button>
          </Panel>
        ))}
      </div>
      <p style={{ color: 'var(--dim)', fontSize: 12, marginTop: 16 }}>
        Training uses the full match engine on a quiet practice ground. Drills share the core gameplay; dedicated scripted objectives are a planned enhancement.
      </p>
    </Screen>
  );
}
