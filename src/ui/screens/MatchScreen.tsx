import { useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import type { AppStore } from '../../app/AppStore';
import { MatchView } from '../../render/MatchView';
import type { GameplayCamera } from '../../camera/CameraDirector';
import { MatchHUD } from './MatchHUD';
import { Button, Segmented } from '../components/ui';
import { useStore } from '../useStore';

export function MatchScreen({ app }: { app: AppStore }) {
  const st = useStore(app.state);
  const containerRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<MatchView | null>(null);
  const [view, setView] = useState<MatchView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [finished, setFinished] = useState(false);
  const pending = st.pendingMatch;

  useEffect(() => {
    if (!pending || !containerRef.current) return;
    let disposed = false;
    let v: MatchView | null = null;
    const container = containerRef.current;
    app.setLoading('Building stadium');
    MatchView.create({
      container,
      config: pending.config,
      audio: app.audio,
      quality: app.settings.quality,
      touch: app.mobile || 'ontouchstart' in window,
      touchLayout: app.settings.touchLayout,
      onStateChange: () => checkFinish(),
    })
      .then((created) => {
        if (disposed) {
          created.dispose();
          return;
        }
        v = created;
        viewRef.current = created;
        created.setGameplayCamera(app.settings.camera);
        created.setZoom(app.settings.cameraZoom);
        created.observeResize();
        created.start();
        if (!app.audio.isStarted) app.audio.start().then(() => app.audio.setSettings(app.settings.audio));
        else app.audio.resume();
        setView(created);
      })
      .catch((e) => {
        console.error(e);
        setError(String(e?.message ?? e));
      });

    function checkFinish() {
      if (v && v.engine.finished && !disposed) setFinished(true);
    }
    const interval = setInterval(checkFinish, 500);

    const onResize = () => v?.resize();
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    const onVis = () => {
      if (document.hidden) v?.setPaused(true);
    };
    document.addEventListener('visibilitychange', onVis);

    return () => {
      disposed = true;
      clearInterval(interval);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
      document.removeEventListener('visibilitychange', onVis);
      app.audio.stopMusic();
      v?.dispose();
      viewRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const finishToResult = () => {
    const v = viewRef.current;
    if (!v || !pending) return;
    const r = v.result();
    app.finishMatch({
      title: pending.title,
      score: r.score,
      homeId: r.home.id,
      awayId: r.away.id,
      winner: r.winner,
      shootout: r.shootout ? r.shootout.scores : null,
    });
  };

  const openMenu = () => {
    viewRef.current?.setPaused(true);
    app.audio.suspend();
    setMenuOpen(true);
  };
  const resume = () => {
    setMenuOpen(false);
    viewRef.current?.setPaused(false);
    app.audio.resume();
  };

  if (error) {
    return (
      <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', padding: 24, textAlign: 'center' }}>
        <div>
          <h2 style={{ fontSize: 26 }}>Couldn’t start the match</h2>
          <p style={{ color: 'var(--muted)', maxWidth: 360, margin: '8px auto 20px' }}>{error}</p>
          <Button onClick={() => app.returnFromResult()}>Back to menu</Button>
        </div>
      </div>
    );
  }

  return (
    <div style={{ position: 'absolute', inset: 0, background: '#05080e' }}>
      <div ref={containerRef} style={{ position: 'absolute', inset: 0 }} />
      {!view && (
        <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', zIndex: 30 }}>
          <div style={{ textAlign: 'center' }}>
            <Loader2 size={40} className="spin" style={{ color: 'var(--accent)' }} />
            <div style={{ marginTop: 14, fontFamily: 'var(--head)', fontSize: 20 }}>{st.loadingLabel}…</div>
            <div style={{ color: 'var(--dim)', fontSize: 13, marginTop: 4 }}>{pending?.title}</div>
          </div>
        </div>
      )}
      {view && <MatchHUD view={view} onPause={openMenu} />}
      {view && <IntroReplayControls view={view} />}
      {view && finished && <EndOverlay onContinue={finishToResult} />}
      {view && menuOpen && <PauseMenu app={app} view={view} onResume={resume} onQuit={() => finishToResult()} />}
    </div>
  );
}

function IntroReplayControls({ view }: { view: MatchView }) {
  const hud = useStore(view.hud);
  if (!hud) return null;
  const phase = hud.phase;
  if (phase === 'intro') {
    return (
      <button onClick={() => view.skipIntro()} style={{ position: 'absolute', bottom: 'calc(var(--sab) + 18px)', right: 'calc(var(--sar) + 18px)', zIndex: 15, pointerEvents: 'auto', background: 'rgba(8,12,20,0.85)', border: '1px solid var(--border)', color: '#fff', padding: '8px 16px', borderRadius: 10, fontFamily: 'var(--head)' }}>
        Skip intro →
      </button>
    );
  }
  if (phase === 'celebration' || phase === 'replay') {
    return (
      <button onClick={() => view.skipReplay()} style={{ position: 'absolute', bottom: 'calc(var(--sab) + 18px)', right: 'calc(var(--sar) + 18px)', zIndex: 15, pointerEvents: 'auto', background: 'rgba(8,12,20,0.85)', border: '1px solid var(--border)', color: '#fff', padding: '8px 16px', borderRadius: 10, fontFamily: 'var(--head)' }}>
        Skip →
      </button>
    );
  }
  return null;
}

function EndOverlay({ onContinue }: { onContinue: () => void }) {
  return (
    <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', background: 'rgba(5,8,14,0.4)', zIndex: 25 }}>
      <Button variant="primary" onClick={onContinue} style={{ pointerEvents: 'auto', fontSize: 20, padding: '14px 32px' }}>
        View result →
      </Button>
    </div>
  );
}

function PauseMenu({ app, view, onResume, onQuit }: { app: AppStore; view: MatchView; onResume: () => void; onQuit: () => void }) {
  const [cam, setCam] = useState<GameplayCamera>(app.settings.camera);
  return (
    <div style={{ position: 'absolute', inset: 0, background: 'rgba(5,8,14,0.85)', display: 'grid', placeItems: 'center', zIndex: 40, backdropFilter: 'blur(4px)' }}>
      <div style={{ width: 'min(90vw, 380px)', background: 'var(--panel-solid)', border: '1px solid var(--border)', borderRadius: 16, padding: 24 }}>
        <h2 style={{ fontSize: 30, marginBottom: 18, textAlign: 'center' }}>Paused</h2>
        <div style={{ marginBottom: 12, fontSize: 13, color: 'var(--muted)' }}>Camera</div>
        <Segmented
          options={[
            { value: 'broadcast', label: 'TV' },
            { value: 'dynamic', label: 'Dynamic' },
            { value: 'closeup', label: 'Close' },
          ]}
          value={cam}
          onChange={(v) => {
            setCam(v);
            view.setGameplayCamera(v);
            app.updateSettings((s) => (s.camera = v));
          }}
          style={{ marginBottom: 18 }}
        />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <Button variant="primary" full onClick={onResume}>
            Resume
          </Button>
          <Button full onClick={onQuit} variant="danger">
            End match
          </Button>
        </div>
      </div>
    </div>
  );
}
