import { describe, expect, it, beforeAll } from 'vitest';
import { installDomStubs } from './helpers/domStub';

beforeAll(() => installDomStubs());

/**
 * Construction-time smoke tests for the rendering modules. These do not draw real
 * GL, but they build every procedural geometry/texture and animator, which is where
 * most wiring bugs surface (NaN vertices, bad indices, undefined attributes).
 */
describe('render construction', () => {
  it('builds player geometry at every detail level without NaNs', async () => {
    const { buildPlayerGeometry } = await import('../src/render/player/PlayerGeometry');
    for (const detail of [0, 1, 2]) {
      for (const hair of [0, 1, 2, 3, 4, 5]) {
        const g = buildPlayerGeometry(hair, detail);
        const pos = g.getAttribute('position');
        expect(pos.count).toBeGreaterThan(50);
        const arr = pos.array as Float32Array;
        for (let i = 0; i < arr.length; i++) expect(Number.isFinite(arr[i])).toBe(true);
        const si = g.getAttribute('skinIndex');
        const sw = g.getAttribute('skinWeight');
        expect(si.count).toBe(pos.count);
        expect(sw.count).toBe(pos.count);
        // Weights should sum to ~1.
        const w = sw.array as Float32Array;
        for (let i = 0; i < w.length; i += 4) {
          const sum = w[i] + w[i + 1] + w[i + 2] + w[i + 3];
          expect(Math.abs(sum - 1)).toBeLessThan(0.001);
        }
      }
    }
  });

  it('paints a kit texture atlas', async () => {
    const { paintPlayerTexture } = await import('../src/render/player/KitTexture');
    const { defaultTeams } = await import('../src/data/teams');
    const team = defaultTeams()[0];
    const tex = paintPlayerTexture({
      kit: team.kits.home,
      crest: team.crest,
      number: 9,
      name: 'TESTER',
      skin: '#d3a27a',
      hair: '#2a1d14',
      beard: 1,
      isGK: false,
      captain: true,
      size: 256,
    });
    expect(tex).toBeDefined();
    expect((tex.image as { width: number }).width).toBe(256);
  });

  it('drives the animator through every action for both feet', async () => {
    const { Animator } = await import('../src/render/player/Animator');
    const { emptyPose } = await import('../src/sim/Replay');
    const actions = ['none', 'kick', 'tackle', 'slide', 'jump', 'fall', 'dive', 'catch', 'celebrate', 'dejected', 'skill', 'trap', 'hold'] as const;
    const kicks = ['pass', 'shot', 'finesse', 'lob', 'cross', 'chip', 'clear', 'gkthrow', 'gkpunt', 'throwin', 'header'] as const;
    for (const left of [false, true]) {
      const anim = new Animator();
      for (const action of actions) {
        for (const kk of kicks) {
          const pose = emptyPose();
          pose.action = action;
          pose.kickKind = action === 'kick' ? kk : null;
          pose.skill = action === 'skill' ? 'roulette' : null;
          pose.vx = 4;
          pose.heading = 0.6;
          pose.actionParam = 1;
          pose.diveSide = left ? -1 : 1;
          pose.diveHeight = 1.4;
          for (let t = 0; t < 4; t++) {
            pose.actionTime = t * 0.12;
            const out = anim.update(pose, 1 / 60, { isGK: action === 'catch', leftFooted: left, gkReady: 0.5, lookX: 3, lookZ: 3 });
            for (let i = 0; i < out.length; i++) expect(Number.isFinite(out[i])).toBe(true);
          }
        }
      }
    }
  });

  it('builds crests for every shape/emblem on a 2D canvas', async () => {
    const { drawCrest } = await import('../src/data/crest');
    const { TEAM_IDENTITIES, generateTeam } = await import('../src/data/teams');
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 160;
    const ctx = canvas.getContext('2d')!;
    TEAM_IDENTITIES.forEach((id, i) => {
      const t = generateTeam(id, i);
      expect(() => drawCrest(ctx, t.crest, 0, 0, 100)).not.toThrow();
    });
  });

  it('computes crest layers for every shape and emblem', async () => {
    const { crestLayers } = await import('../src/data/crest');
    const shapes = ['shield', 'round', 'modern', 'classic', 'diamond', 'hexagon'] as const;
    const emblems = ['star', 'ball', 'wing', 'wave', 'mountain', 'bolt', 'crown', 'tower', 'leaf', 'sun', 'anchor', 'flame'] as const;
    for (const shape of shapes) {
      for (const emblem of emblems) {
        const layers = crestLayers({ shape, emblem, primary: '#c8102e', secondary: '#fff', accent: '#000', initials: 'AB', stripes: true });
        expect(layers.length).toBeGreaterThan(2);
      }
    }
  });
});
