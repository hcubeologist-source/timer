import { afterEach, describe, expect, it, vi } from 'vitest';
import { inspectionSetting, modeFor, MODE_IDS, takesPresses, withoutCube } from './modes';
import { readSettings, recallSettings } from './settings';

describe('the way of timing', () => {
  it('is the chosen one wherever that is possible', () => {
    expect(MODE_IDS.map((mode) => modeFor(mode, '333'))).toEqual(MODE_IDS);
  });
  it('goes without the cube for other puzzles', () => {
    expect([modeFor('smart-cube', '444'), modeFor('gan-timer+cube', '444'), modeFor('qiyi-timer+cube', 'pyram')])
      .toEqual(['keyboard', 'gan-timer', 'qiyi-timer']);
  });
  it('needs a timer blindfolded, where the clock starts before the first turn', () => {
    expect([modeFor('smart-cube', '333bf'), modeFor('gan-timer+cube', '333bf')]).toEqual(['keyboard', 'gan-timer+cube']);
  });
  it('is always typing for Fewest Moves', () => {
    expect(new Set(MODE_IDS.map((mode) => modeFor(mode, '333fm')))).toEqual(new Set(['typing']));
  });
  it('leaves Space alone when a cube does the work', () => {
    expect(MODE_IDS.filter(takesPresses)).toEqual(['keyboard', 'gan-timer', 'qiyi-timer']);
    expect(['keyboard', 'qiyi-timer', 'gan-timer+cube'].map((mode) => inspectionSetting(mode as 'keyboard')))
      .toEqual(['inspection', 'timerInspection', 'cubeInspection']);
    expect(['smart-cube', 'gan-timer+cube'].map((mode) => withoutCube(mode as 'smart-cube'))).toEqual(['keyboard', 'gan-timer']);
  });
});

describe('settings saved before there were modes', () => {
  const store = (saved: Record<string, unknown>) =>
    vi.stubGlobal('localStorage', { getItem: (key: string) => JSON.stringify(saved[key.replace('cube-timer:', '')] ?? null) });
  afterEach(() => void vi.unstubAllGlobals());

  it('keep typing, and the inspection of a GAN timer', () => {
    expect(readSettings({ entry: 'typing', resetInspection: false })).toMatchObject({ mode: 'typing', timerInspection: false });
    expect(readSettings({ entry: 'timer', resetInspection: true })).toMatchObject({ mode: 'keyboard', timerInspection: true });
  });
  it('go on with the smart cube used last', () => {
    store({ settings: { entry: 'timer' }, 'last-cube': 'GAN-1' });
    expect(recallSettings().mode).toBe('smart-cube');
    store({ settings: { mode: 'keyboard' }, 'last-cube': 'GAN-1' });
    expect(recallSettings().mode).toBe('keyboard');
    store({});
    expect(recallSettings().mode).toBe('keyboard');
  });
  it('are not broken by a mode that does not exist', () => {
    expect(readSettings({ mode: 'abacus' }).mode).toBe('keyboard');
  });
});
