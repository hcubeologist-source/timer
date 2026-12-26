import { describe, expect, it } from 'vitest';
import { applyAlg, faceTurn, SOLVED } from './cube3';
import { FACES } from './cubeNet';
import { CUBE, TurnQueue } from './turnQueue';

const turn = (name: string) => faceTurn(FACES.indexOf(name[0]), name.endsWith("'") ? -1 : 1);
const FRAME = 1000 / 60;

describe('TurnQueue', () => {
  it('shows one turn in about a tenth of a second, without a jump', () => {
    const queue = new TurnQueue(SOLVED, CUBE);
    queue.add(turn('R'));
    const angles = [0];
    while (!queue.isStill) angles.push(queue.advance(FRAME).angles[2]);
    expect(angles.length * FRAME).toBeGreaterThan(70);
    expect(angles.length * FRAME).toBeLessThan(150);
    const steps = angles.slice(1, -1).map((angle, i) => Math.abs(angle - angles[i]));
    expect(Math.max(...steps)).toBeLessThan(0.6);
    expect(queue.advance(FRAME).stickers.join()).toBe(applyAlg(SOLVED, 'R').join());
  });
  it('keeps up at sixteen turns a second and never runs far behind', () => {
    const queue = new TurnQueue(SOLVED, CUBE);
    const alg = "R U R' U' F' L D' B U R' F L' U' B' D R U' F".split(' ');
    let most = 0;
    let clock = 0;
    for (const [i, name] of alg.entries()) {
      queue.add(turn(name));
      for (; clock < (i + 1) * 62; clock += FRAME) queue.advance(FRAME);
      most = Math.max(most, queue.waiting);
      expect(queue.end.join()).toBe(applyAlg(SOLVED, alg.slice(0, i + 1).join(' ')).join());
    }
    expect(most).toBeLessThanOrEqual(2);
    for (let i = 0; i < 6; i++) queue.advance(FRAME);
    expect(queue.isStill).toBe(true);
  });
  it('runs a double turn and opposite sides together', () => {
    const queue = new TurnQueue(SOLVED, CUBE);
    ['U', 'U', 'D'].forEach((name) => queue.add(turn(name)));
    const pose = queue.advance(40);
    expect(pose.angles.filter((angle) => angle !== 0)).toHaveLength(2);
    let frames = 0;
    while (!queue.isStill && frames++ < 60) queue.advance(FRAME);
    expect(frames * FRAME).toBeLessThan(230);
    expect(queue.end.join()).toBe(applyAlg(SOLVED, 'U2 D').join());
  });
  it('catches up at once after the page was away', () => {
    const queue = new TurnQueue(SOLVED, CUBE);
    const alg = "R U F L D B R U F L D B R U".split(' ');
    alg.forEach((name) => queue.add(turn(name)));
    for (let i = 0; i < 12; i++) queue.advance(FRAME);
    expect(queue.isStill).toBe(true);
    expect(queue.end.join()).toBe(applyAlg(SOLVED, alg.join(' ')).join());
  });
});
