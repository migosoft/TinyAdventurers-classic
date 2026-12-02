import { describe, expect, it } from 'vitest';
import { chainStep } from './chain';

const rates = [10, 8, 6];
const fresh = () => ({ links: new Float32Array(6), vel: new Float32Array(6) });

describe('chainStep', () => {
  it('dt 0 changes nothing', () => {
    const { links, vel } = fresh();
    links[0] = 0.3; vel[1] = 0.2;
    const links0 = [...links], vel0 = [...vel];
    chainStep(links, vel, 1, 1, rates, 0);
    expect([...links]).toEqual(links0);
    expect([...vel]).toEqual(vel0);
  });
  it('a long frame snaps every link to the root with zero speed', () => {
    const { links, vel } = fresh();
    vel.fill(3);
    chainStep(links, vel, 1.5, -0.5, rates, 0.5);
    for (let i = 0; i < 6; i += 2) { expect(links[i]).toBeCloseTo(1.5); expect(links[i + 1]).toBeCloseTo(-0.5); }
    expect([...vel].every((v) => v === 0)).toBe(true);
  });
  it('the frame rate hardly shifts the result', () => {
    const a = fresh(), b = fresh();
    for (let i = 0; i < 60; i++) chainStep(a.links, a.vel, 1, -0.5, rates, 1 / 60);
    for (let i = 0; i < 30; i++) chainStep(b.links, b.vel, 1, -0.5, rates, 1 / 30);
    for (let i = 0; i < 6; i++) expect(Math.abs(a.links[i] - b.links[i])).toBeLessThan(1e-3);
  });
  it('stays finite over 10 000 steps', () => {
    const { links, vel } = fresh();
    for (let i = 0; i < 10000; i++) chainStep(links, vel, Math.sin(i), Math.cos(i), rates, 1 / 60);
    expect([...links, ...vel].every(Number.isFinite)).toBe(true);
  });
});
