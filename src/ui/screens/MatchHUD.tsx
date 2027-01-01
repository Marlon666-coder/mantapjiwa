import { useEffect, useMemo, useState } from 'react';
import { Pause } from 'lucide-react';
import type { MatchView } from '../../render/MatchView';
import { passAccuracy } from '../../sim/MatchStats';
import { PITCH } from '../../sim/constants';
import { useStore } from '../useStore';
import { Crest } from '../components/Crest';
import type { HudSnapshot, RadarBlip, Toast } from '../../render/HudState';

export function MatchHUD({ view, onPause }: { view: MatchView; onPause: () => void }) {
  const hud = useStore(view.hud) as HudSnapshot;
  const toasts = useStore(view.toasts);
  const radar = useStore(view.radar);
  const [landscape, setLandscape] = useState(true);
  useEffect(() => {
    const check = () => setLandscape(window.innerWidth >= window.innerHeight || window.innerWidth > 720);
    check();
    window.addEventListener('resize', check);
    window.addEventListener('orientationchange', check);
    return () => {
      window.removeEventListener('resize', check);
      window.removeEventListener('orientationchange', check);
    };
  }, []);
  if (!hud) return null;
  const home = view.engine.teams[0];
  const away = view.engine.teams[1];
  const showResultBanner = hud.phase === 'goal' || hud.phase === 'celebration';

  return (
    <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 10, fontFamily: 'var(--body)' }}>
      {!landscape && <RotateNotice />}
      {/* Scoreboard */}
      <div style={{ position: 'absolute', top: 'calc(var(--sat) + 10px)', left: '50%', transform: 'translateX(-50%)', pointerEvents: 'auto' }}>
        <div style={{ display: 'flex', alignItems: 'stretch', background: 'rgba(8,12,20,0.88)', borderRadius: 10, overflow: 'hidden', border: '1px solid var(--border)', boxShadow: '0 6px 20px rgba(0,0,0,0.5)' }}>
          <TeamTab crest={home.data.crest} short={hud.home.short} color={hud.home.primary} align="right" />
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 14px', background: 'rgba(0,0,0,0.3)' }}>
            <span className="mono" style={{ fontSize: 26, fontFamily: 'var(--head)', fontWeight: 800 }}>{hud.score[0]}</span>
            <span style={{ color: 'var(--dim)' }}>:</span>
            <span className="mono" style={{ fontSize: 26, fontFamily: 'var(--head)', fontWeight: 800 }}>{hud.score[1]}</span>
          </div>
          <TeamTab crest={away.data.crest} short={hud.away.short} color={hud.away.primary} align="left" />
        </div>
        <div style={{ textAlign: 'center', marginTop: 4, display: 'flex', justifyContent: 'center', gap: 8, alignItems: 'center' }}>
          <span className="mono" style={{ background: 'rgba(8,12,20,0.88)', border: '1px solid var(--border)', borderRadius: 6, padding: '2px 10px', fontSize: 13, fontFamily: 'var(--head)' }}>
            {hud.clock}
            {hud.added > 0 && <span style={{ color: 'var(--warn)' }}> +{hud.added}</span>}
          </span>
          {hud.competition && <span style={{ fontSize: 11, color: 'var(--muted)' }}>{hud.competition}</span>}
        </div>
      </div>

      <button onClick={onPause} style={{ position: 'absolute', top: 'calc(var(--sat) + 10px)', right: 'calc(var(--sar) + 14px)', pointerEvents: 'auto', width: 40, height: 40, borderRadius: 10, background: 'rgba(8,12,20,0.85)', border: '1px solid var(--border)', display: 'grid', placeItems: 'center', color: 'var(--text)' }}>
        <Pause size={18} />
      </button>

      {/* Possession bar */}
      <div style={{ position: 'absolute', top: 'calc(var(--sat) + 62px)', left: '50%', transform: 'translateX(-50%)', width: 220, maxWidth: '50vw' }}>
        <div style={{ display: 'flex', height: 4, borderRadius: 2, overflow: 'hidden', background: 'rgba(0,0,0,0.4)' }}>
          <div style={{ width: `${hud.possession[0]}%`, background: hud.home.primary, transition: 'width 0.5s ease' }} />
          <div style={{ width: `${hud.possession[1]}%`, background: hud.away.primary, transition: 'width 0.5s ease' }} />
        </div>
      </div>

      {/* Active player + stamina (bottom-left or center) */}
      {hud.active && (
        <div style={{ position: 'absolute', bottom: 'calc(var(--sab) + 14px)', left: '50%', transform: 'translateX(-50%)', textAlign: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: 'rgba(8,12,20,0.8)', border: '1px solid var(--border)', borderRadius: 8, padding: '5px 12px' }}>
            <span style={{ fontFamily: 'var(--head)', fontWeight: 800, fontSize: 16, color: view.engine.config.humanSide !== null ? view.engine.teams[view.engine.config.humanSide].kit.accent : '#fff' }}>{hud.active.number}</span>
            <span style={{ fontSize: 13 }}>{hud.active.name}</span>
            <span style={{ fontSize: 11, color: 'var(--muted)' }}>{hud.active.position}</span>
            <span style={{ width: 54, height: 5, borderRadius: 3, background: 'rgba(255,255,255,0.12)', overflow: 'hidden' }}>
              <span style={{ display: 'block', height: '100%', width: `${hud.active.stamina * 100}%`, background: hud.active.stamina > 0.5 ? 'var(--accent)' : hud.active.stamina > 0.25 ? 'var(--warn)' : 'var(--danger)' }} />
            </span>
          </div>
          {hud.showCharge && (
            <div style={{ width: 120, height: 6, margin: '6px auto 0', borderRadius: 3, background: 'rgba(0,0,0,0.5)', overflow: 'hidden' }}>
              <div style={{ height: '100%', width: `${hud.chargeRatio * 100}%`, background: 'linear-gradient(90deg, var(--accent), var(--danger))' }} />
            </div>
          )}
        </div>
      )}

      {/* Radar */}
      <Radar blips={radar} homeColor={hud.home.primary} awayColor={hud.away.primary} />

      {/* Toasts */}
      <div style={{ position: 'absolute', top: '22%', left: '50%', transform: 'translateX(-50%)', display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'center' }}>
        {toasts.map((t) => (
          <ToastView key={t.id} toast={t} />
        ))}
      </div>

      {/* Goal banner */}
      {showResultBanner && view.engine.lastScorer && (
        <div className="fade-in" style={{ position: 'absolute', bottom: '26%', left: 'calc(var(--sal) + 32px)' }}>
          <div style={{ fontFamily: 'var(--head)', fontSize: 'clamp(40px, 9vw, 96px)', fontWeight: 800, color: '#fff', textShadow: '0 4px 24px rgba(0,0,0,0.7)', lineHeight: 0.9 }}>GOAL</div>
          <div style={{ fontFamily: 'var(--head)', fontSize: 24 }}>{view.engine.lastScorer.name}</div>
        </div>
      )}

      {/* Commentary ticker */}
      {hud.commentary && (hud.phase === 'play' || hud.phase === 'deadball') && (
        <div style={{ position: 'absolute', bottom: 'calc(var(--sab) + 4px)', left: 'calc(var(--sal) + 12px)', fontSize: 12, color: 'var(--muted)', maxWidth: '40vw' }}>
          {hud.commentary}
        </div>
      )}
    </div>
  );
}

function TeamTab({ crest, short, color, align }: { crest: import('../../data/types').CrestDef; short: string; color: string; align: 'left' | 'right' }) {
  return (
    <div style={{ display: 'flex', flexDirection: align === 'right' ? 'row' : 'row-reverse', alignItems: 'center', gap: 8, padding: '6px 12px', borderBottom: `3px solid ${color}` }}>
      <span style={{ fontFamily: 'var(--head)', fontWeight: 700, fontSize: 17 }}>{short}</span>
      <Crest crest={crest} size={24} />
    </div>
  );
}

function Radar({ blips, homeColor, awayColor }: { blips: RadarBlip[]; homeColor: string; awayColor: string }) {
  const W = 150;
  const H = (W * PITCH.width) / PITCH.length;
  return (
    <div style={{ position: 'absolute', bottom: 'calc(var(--sab) + 12px)', right: 'calc(var(--sar) + 12px)', width: W, height: H, background: 'rgba(6,10,16,0.78)', border: '1px solid var(--border)', borderRadius: 8, overflow: 'hidden' }}>
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`}>
        <rect x={1} y={1} width={W - 2} height={H - 2} fill="none" stroke="rgba(255,255,255,0.18)" />
        <line x1={W / 2} y1={2} x2={W / 2} y2={H - 2} stroke="rgba(255,255,255,0.12)" />
        <circle cx={W / 2} cy={H / 2} r={H * 0.16} fill="none" stroke="rgba(255,255,255,0.12)" />
        {blips.map((b, i) => {
          const x = ((b.x + 1) / 2) * W;
          const y = ((b.z + 1) / 2) * H;
          if (b.ball) return <circle key={i} cx={x} cy={y} r={2.4} fill="#fff" stroke="#000" strokeWidth={0.6} />;
          const c = b.side === 0 ? homeColor : awayColor;
          return <circle key={i} cx={x} cy={y} r={b.active ? 3.4 : 2.2} fill={c} stroke={b.active ? '#fff' : 'rgba(0,0,0,0.4)'} strokeWidth={b.active ? 1.2 : 0.5} />;
        })}
      </svg>
    </div>
  );
}

function ToastView({ toast }: { toast: Toast }) {
  const colors = useMemo(() => {
    switch (toast.tone) {
      case 'goal':
        return { bg: 'linear-gradient(135deg, #2ee6a6, #3aa0ff)', fg: '#05121a' };
      case 'warn':
        return { bg: 'rgba(255,176,32,0.9)', fg: '#1a1205' };
      case 'good':
        return { bg: 'rgba(46,230,166,0.9)', fg: '#05121a' };
      default:
        return { bg: 'rgba(8,12,20,0.9)', fg: '#fff' };
    }
  }, [toast.tone]);
  return (
    <div className="fade-in" style={{ background: colors.bg, color: colors.fg, borderRadius: 10, padding: toast.tone === 'goal' ? '10px 26px' : '7px 16px', textAlign: 'center', boxShadow: '0 8px 24px rgba(0,0,0,0.5)' }}>
      <div style={{ fontFamily: 'var(--head)', fontWeight: 800, fontSize: toast.tone === 'goal' ? 30 : 16, letterSpacing: '0.04em' }}>{toast.text}</div>
      {toast.sub && <div style={{ fontSize: 12, opacity: 0.85 }}>{toast.sub}</div>}
    </div>
  );
}

function RotateNotice() {
  return (
    <div style={{ position: 'absolute', inset: 0, background: 'rgba(5,8,14,0.95)', display: 'grid', placeItems: 'center', pointerEvents: 'auto', zIndex: 50, textAlign: 'center', padding: 24 }}>
      <div>
        <div style={{ fontSize: 48, animation: 'spin 2s ease-in-out infinite' }}>📱</div>
        <h2 style={{ fontSize: 26, marginTop: 12 }}>Rotate your device</h2>
        <p style={{ color: 'var(--muted)', maxWidth: 260 }}>PROJECT STADIUM plays best in landscape. Turn your phone sideways to continue.</p>
      </div>
    </div>
  );
}

export { passAccuracy };
