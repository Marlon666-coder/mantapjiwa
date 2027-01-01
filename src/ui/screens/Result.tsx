import type { AppStore } from '../../app/AppStore';
import { useStore } from '../useStore';
import { Crest } from '../components/Crest';
import { Button, Panel } from '../components/ui';

export function Result({ app }: { app: AppStore }) {
  const st = useStore(app.state);
  const r = st.lastResult;
  if (!r) {
    app.returnFromResult();
    return null;
  }
  const home = app.team(r.homeId)!;
  const away = app.team(r.awayId)!;
  const humanSide = st.pendingMatch?.config.humanSide ?? null;
  const won = r.winner !== null && humanSide !== null && r.winner === humanSide;
  const lost = r.winner !== null && humanSide !== null && r.winner !== humanSide;
  const verdict = humanSide === null ? 'FULL TIME' : won ? 'VICTORY' : lost ? 'DEFEAT' : 'DRAW';
  const color = won ? 'var(--accent)' : lost ? 'var(--danger)' : 'var(--gold)';

  return (
    <div className="fade-in" style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', padding: 24, background: 'radial-gradient(circle at 50% 20%, rgba(46,230,166,0.08), transparent), var(--bg)' }}>
      <div style={{ width: 'min(94vw, 560px)', textAlign: 'center' }}>
        <div style={{ fontSize: 12, letterSpacing: '0.3em', color: 'var(--muted)' }}>{r.title.toUpperCase()}</div>
        <h1 style={{ fontSize: 'clamp(40px, 9vw, 72px)', color, marginTop: 4 }}>{verdict}</h1>
        <Panel style={{ padding: 24, marginTop: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 20 }}>
            <TeamEnd crest={home.crest} name={home.name} />
            <div style={{ fontFamily: 'var(--head)', fontWeight: 800, fontSize: 56 }}>
              {r.score[0]}<span style={{ color: 'var(--dim)', margin: '0 10px' }}>-</span>{r.score[1]}
            </div>
            <TeamEnd crest={away.crest} name={away.name} />
          </div>
          {r.shootout && (
            <div style={{ marginTop: 10, color: 'var(--muted)', fontSize: 14 }}>
              Penalties: {r.shootout[0]} - {r.shootout[1]}
            </div>
          )}
        </Panel>
        <div style={{ display: 'flex', gap: 12, justifyContent: 'center', marginTop: 22 }}>
          <Button variant="primary" onClick={() => app.returnFromResult()} style={{ fontSize: 18, padding: '12px 32px' }}>Continue</Button>
          <Button variant="ghost" onClick={() => app.go('menu')}>Main menu</Button>
        </div>
      </div>
    </div>
  );
}

function TeamEnd({ crest, name }: { crest: import('../../data/types').CrestDef; name: string }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, width: 120 }}>
      <Crest crest={crest} size={64} />
      <div style={{ fontFamily: 'var(--head)', fontSize: 16, lineHeight: 1 }}>{name}</div>
    </div>
  );
}
