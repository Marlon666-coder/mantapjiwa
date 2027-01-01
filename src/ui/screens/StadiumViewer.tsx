import { useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { PerspectiveCamera, Scene, Vector3, WebGLRenderer, ACESFilmicToneMapping, SRGBColorSpace, PCFShadowMap, Clock } from 'three';
import type { AppStore } from '../../app/AppStore';
import { STADIUMS } from '../../data/stadiums';
import type { TimeOfDay } from '../../data/types';
import { QUALITY_PRESETS, detectQuality } from '../../systems/Quality';
import { Stadium } from '../../stadium/Stadium';
import { Button, Panel, Segmented } from '../components/ui';
import { Screen } from './QuickMatch';

export function StadiumViewer({ app }: { app: AppStore }) {
  const ref = useRef<HTMLDivElement>(null);
  const [id, setId] = useState(STADIUMS[0].id);
  const [time, setTime] = useState<TimeOfDay>(STADIUMS[0].defaultTime);
  const [loading, setLoading] = useState(true);
  const stateRef = useRef<{ renderer: WebGLRenderer; stadium: Stadium; scene: Scene; camera: PerspectiveCamera; raf: number; clock: Clock } | null>(null);
  const def = STADIUMS.find((x) => x.id === id)!;

  useEffect(() => {
    const container = ref.current;
    if (!container) return;
    setLoading(true);
    let disposed = false;
    const gl = document.createElement('canvas').getContext('webgl2');
    const level = app.settings.quality === 'auto' ? detectQuality(gl) : app.settings.quality;
    const q = QUALITY_PRESETS[level];
    const renderer = new WebGLRenderer({ antialias: q.antialias, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, q.maxPixelRatio));
    renderer.outputColorSpace = SRGBColorSpace;
    renderer.toneMapping = ACESFilmicToneMapping;
    renderer.shadowMap.enabled = q.shadows;
    renderer.shadowMap.type = PCFShadowMap;
    container.appendChild(renderer.domElement);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';

    const scene = new Scene();
    const camera = new PerspectiveCamera(45, 1, 0.5, 2000);
    const team = app.allTeams()[0];
    const stadium = new Stadium({
      def,
      time,
      quality: q,
      crowdColors: { home: [team.kits.home.primary, team.kits.home.secondary, team.kits.home.accent], away: ['#ffffff', '#c62828', '#1565c0'] },
      homeColor: team.kits.home.primary,
      awayColor: '#c62828',
    });
    scene.add(stadium.group);
    scene.fog = stadium.fog;
    stadium.buildEnvironment(renderer);

    const clock = new Clock();
    const resize = () => {
      const w = container.clientWidth;
      const h = container.clientHeight;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(container);

    let t = 0;
    const loop = () => {
      if (disposed) return;
      const dt = Math.min(clock.getDelta(), 0.1);
      t += dt;
      const a = t * 0.12;
      const r = 95 - Math.min(40, t * 4);
      camera.position.set(Math.sin(a) * r, 34 + Math.sin(t * 0.2) * 6, Math.cos(a) * r);
      camera.lookAt(0, 4, 0);
      stadium.update(dt, camera.position, new Vector3(0, 0, 0));
      renderer.render(scene, camera);
      stateRef.current!.raf = requestAnimationFrame(loop);
    };
    stateRef.current = { renderer, stadium, scene, camera, raf: 0, clock };
    setLoading(false);
    stateRef.current.raf = requestAnimationFrame(loop);

    return () => {
      disposed = true;
      ro.disconnect();
      if (stateRef.current) cancelAnimationFrame(stateRef.current.raf);
      stadium.dispose();
      renderer.dispose();
      renderer.domElement.remove();
      stateRef.current = null;
    };
  }, [id, time, app, def]);

  return (
    <Screen title="Stadium" app={app}>
      <Panel style={{ padding: 0, overflow: 'hidden', position: 'relative', height: 'min(52vh, 420px)' }}>
        <div ref={ref} style={{ position: 'absolute', inset: 0 }} />
        {loading && (
          <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' }}>
            <Loader2 className="spin" size={34} style={{ color: 'var(--accent)' }} />
          </div>
        )}
        <div style={{ position: 'absolute', left: 16, bottom: 16, right: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 12, pointerEvents: 'none' }}>
          <div style={{ background: 'rgba(6,10,16,0.7)', padding: '10px 16px', borderRadius: 12, backdropFilter: 'blur(6px)' }}>
            <div style={{ fontFamily: 'var(--head)', fontSize: 24 }}>{def.name}</div>
            <div style={{ fontSize: 12, color: 'var(--muted)' }}>{def.city} · {def.capacity.toLocaleString()} capacity</div>
          </div>
          <div style={{ pointerEvents: 'auto' }}>
            <Segmented options={[{ value: 'day', label: 'Day' }, { value: 'sunset', label: 'Sunset' }, { value: 'night', label: 'Night' }]} value={time} onChange={(v) => setTime(v as TimeOfDay)} style={{ width: 210 }} />
          </div>
        </div>
      </Panel>
      <p style={{ color: 'var(--muted)', fontSize: 14, margin: '14px 0' }}>{def.description}</p>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        {STADIUMS.filter((s) => s.id !== 'training-ground').map((s) => (
          <Button key={s.id} variant={s.id === id ? 'primary' : 'default'} onClick={() => { setId(s.id); setTime(s.defaultTime); }}>
            {s.name}
          </Button>
        ))}
      </div>
    </Screen>
  );
}
