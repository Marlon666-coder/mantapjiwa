import { useState } from 'react';
import type { AppStore } from '../../app/AppStore';
import { DIFFICULTY_PARAMS } from '../../data/difficulty';
import type { Difficulty } from '../../data/types';
import type { QualitySetting } from '../../systems/Quality';
import type { GameplayCamera } from '../../camera/CameraDirector';
import { Button, Panel, Segmented, Slider, Toggle } from '../components/ui';
import { Screen, selectStyle } from './QuickMatch';

export function Settings({ app }: { app: AppStore }) {
  const [, force] = useState(0);
  const s = app.settings;
  const up = (mut: (st: typeof s) => void) => {
    app.updateSettings(mut);
    force((n) => n + 1);
  };

  return (
    <Screen title="Settings" app={app}>
      <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))' }}>
        <Panel style={{ padding: 18 }}>
          <H>Audio</H>
          <Toggle label="Mute all" value={s.audio.muted} onChange={(v) => up((x) => (x.audio.muted = v))} />
          <Slider label="Master" value={s.audio.master} min={0} max={1} step={0.05} onChange={(v) => up((x) => (x.audio.master = v))} format={pct} />
          <Slider label="Crowd" value={s.audio.crowd} min={0} max={1} step={0.05} onChange={(v) => up((x) => (x.audio.crowd = v))} format={pct} />
          <Slider label="Sound effects" value={s.audio.sfx} min={0} max={1} step={0.05} onChange={(v) => up((x) => (x.audio.sfx = v))} format={pct} />
          <Slider label="Music" value={s.audio.music} min={0} max={1} step={0.05} onChange={(v) => up((x) => (x.audio.music = v))} format={pct} />
        </Panel>

        <Panel style={{ padding: 18 }}>
          <H>Graphics</H>
          <Label>Quality</Label>
          <Segmented
            options={[{ value: 'auto', label: 'Auto' }, { value: 'low', label: 'Low' }, { value: 'medium', label: 'Med' }, { value: 'high', label: 'High' }]}
            value={s.quality}
            onChange={(v) => up((x) => (x.quality = v as QualitySetting))}
          />
          <div style={{ height: 14 }} />
          <Toggle label="Goal replays" value={s.replays} onChange={(v) => up((x) => (x.replays = v))} />
          <Toggle label="Reduce motion (menus)" value={s.reduceMotion} onChange={(v) => up((x) => (x.reduceMotion = v))} />
          <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 8 }}>Auto adjusts detail to keep the frame rate smooth. Changing quality fully applies on the next match.</div>
        </Panel>

        <Panel style={{ padding: 18 }}>
          <H>Camera</H>
          <Label>Default angle</Label>
          <Segmented
            options={[{ value: 'broadcast', label: 'TV' }, { value: 'dynamic', label: 'Dynamic' }, { value: 'closeup', label: 'Close' }]}
            value={s.camera}
            onChange={(v) => up((x) => (x.camera = v as GameplayCamera))}
          />
          <div style={{ height: 14 }} />
          <Slider label="Zoom" value={s.cameraZoom} min={0.8} max={1.3} step={0.05} onChange={(v) => up((x) => (x.cameraZoom = v))} format={(v) => `${v.toFixed(2)}x`} />
        </Panel>

        <Panel style={{ padding: 18 }}>
          <H>Match</H>
          <Label>Difficulty</Label>
          <select value={s.difficulty} onChange={(e) => up((x) => (x.difficulty = e.target.value as Difficulty))} style={selectStyle}>
            {(Object.keys(DIFFICULTY_PARAMS) as Difficulty[]).map((d) => (
              <option key={d} value={d}>{DIFFICULTY_PARAMS[d].label}</option>
            ))}
          </select>
          <div style={{ height: 12 }} />
          <Slider label="Minutes per half" value={s.halfMinutes} min={1} max={10} step={1} onChange={(v) => up((x) => (x.halfMinutes = v))} format={(v) => `${v} min`} />
          <Toggle label="Offside" value={s.offside} onChange={(v) => up((x) => (x.offside = v))} />
          <Toggle label="Cards" value={s.cards} onChange={(v) => up((x) => (x.cards = v))} />
          <Toggle label="Injuries" value={s.injuries} onChange={(v) => up((x) => (x.injuries = v))} />
        </Panel>

        {(app.mobile || 'ontouchstart' in window) && (
          <Panel style={{ padding: 18 }}>
            <H>Touch controls</H>
            <Label>Joystick side</Label>
            <Segmented options={[{ value: 'left', label: 'Left' }, { value: 'right', label: 'Right' }]} value={s.touchLayout.joystickSide} onChange={(v) => up((x) => (x.touchLayout.joystickSide = v as 'left' | 'right'))} />
            <div style={{ height: 12 }} />
            <Slider label="Button size" value={s.touchLayout.buttonSize} min={48} max={84} step={2} onChange={(v) => up((x) => (x.touchLayout.buttonSize = v))} format={(v) => `${v}px`} />
            <Slider label="Joystick size" value={s.touchLayout.joystickSize} min={100} max={170} step={5} onChange={(v) => up((x) => (x.touchLayout.joystickSize = v))} format={(v) => `${v}px`} />
            <Slider label="Opacity" value={s.touchLayout.opacity} min={0.3} max={1} step={0.05} onChange={(v) => up((x) => (x.touchLayout.opacity = v))} format={pct} />
            <Slider label="Sensitivity" value={s.touchLayout.sensitivity} min={0.6} max={1.6} step={0.05} onChange={(v) => up((x) => (x.touchLayout.sensitivity = v))} format={(v) => `${v.toFixed(2)}x`} />
          </Panel>
        )}

        <Panel style={{ padding: 18 }}>
          <H>Keyboard</H>
          <div style={{ fontSize: 13, color: 'var(--muted)', lineHeight: 1.9 }}>
            <Key k="W A S D">Move</Key>
            <Key k="Shift">Sprint</Key>
            <Key k="J / Space">Shoot</Key>
            <Key k="K">Pass / Tackle</Key>
            <Key k="L">Through ball</Key>
            <Key k="I">Lob / Cross</Key>
            <Key k="U">Sliding tackle</Key>
            <Key k="O">Skill move</Key>
            <Key k="Tab / Q">Switch player</Key>
            <Key k="E / Ctrl">Finesse / Contain</Key>
            <Key k="Esc / P">Pause</Key>
          </div>
          <div style={{ fontSize: 12, color: 'var(--dim)', marginTop: 8 }}>Gamepads use the standard mapping automatically.</div>
        </Panel>
      </div>

      <div style={{ marginTop: 20, display: 'flex', gap: 12 }}>
        <Button variant="danger" onClick={() => { if (confirm('Reset all progress and settings?')) { app.save.reset(); force((n) => n + 1); } }}>Reset all data</Button>
      </div>
    </Screen>
  );
}

function H({ children }: { children: React.ReactNode }) {
  return <h3 style={{ fontSize: 20, marginBottom: 12 }}>{children}</h3>;
}
function Label({ children }: { children: React.ReactNode }) {
  return <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 6 }}>{children}</div>;
}
function Key({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
      <span style={{ fontFamily: 'var(--head)', color: 'var(--text)' }}>{k}</span>
      <span>{children}</span>
    </div>
  );
}
const pct = (v: number) => `${Math.round(v * 100)}%`;
