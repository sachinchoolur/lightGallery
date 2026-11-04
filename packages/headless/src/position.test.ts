import { describe, expect, it } from 'vitest';

import { getNavSpring, getSpringSettleTime, MOTION_SPRINGS } from './motion';
import { createPosition, indexAtPosition } from './position';

function run(position: ReturnType<typeof createPosition>, ms: number, dt = 16) {
    const commits: number[] = [];
    let settledAt: number | null = null;
    for (let t = dt; t <= ms; t += dt) {
        const step = position.step(dt);
        if (step.committed !== null) commits.push(step.committed);
        if (step.settled && settledAt === null) settledAt = t;
    }
    return { commits, settledAt };
}

describe('createPosition', () => {
    it('rests on its index and flies to a target on the navigation spring', () => {
        const p = createPosition({ index: 2, speed: 400 });
        expect(p.state).toMatchObject({ position: 2, index: 2, phase: 'rest' });
        p.navigate(3);
        expect(p.state.phase).toBe('flight');
        const { commits, settledAt } = run(p, 2000);
        expect(commits).toEqual([3]);
        expect(p.state).toMatchObject({
            position: 3,
            index: 3,
            phase: 'rest',
            velocity: 0,
        });
        // Within 1% by `speed`, at rest (0.1%) somewhat later.
        expect(settledAt).toBeGreaterThan(400);
        expect(settledAt).toBeLessThan(
            getSpringSettleTime(getNavSpring(400), 0.001) + 50,
        );
    });

    it('commits the index at the midpoint, not at the start or the end', () => {
        const p = createPosition({ index: 0, speed: 400 });
        p.navigate(1);
        let committedAt: number | null = null;
        for (let t = 16; t <= 2000 && committedAt === null; t += 16) {
            const step = p.step(16);
            if (step.committed !== null) committedAt = t;
            if (committedAt !== null) {
                expect(p.state.position).toBeGreaterThanOrEqual(0.5);
            }
        }
        expect(committedAt).not.toBeNull();
        expect(committedAt!).toBeGreaterThan(16);
        expect(committedAt!).toBeLessThan(400);
    });

    it('retargets a flight from where it is, carrying the velocity', () => {
        const p = createPosition({ index: 0, speed: 400 });
        p.navigate(1);
        run(p, 96);
        const mid = p.state;
        expect(mid.position).toBeGreaterThan(0);
        expect(mid.velocity).toBeGreaterThan(0);
        p.navigate(2);
        expect(p.state.position).toBe(mid.position);
        expect(p.state.velocity).toBe(mid.velocity);
        const { commits } = run(p, 3000);
        expect(commits).toEqual([1, 2]);
        expect(p.state.position).toBe(2);
    });

    it('a navigation caught and sent back before the midpoint never commits', () => {
        const p = createPosition({ index: 0, speed: 400 });
        p.navigate(1);
        run(p, 48);
        expect(p.state.index).toBe(0);
        p.navigate(0);
        const { commits } = run(p, 2000);
        expect(commits).toEqual([]);
        expect(p.state).toMatchObject({ position: 0, index: 0 });
    });

    it('the finger takes over mid-flight and the release springs on glide', () => {
        const p = createPosition({ index: 0, speed: 400 });
        p.navigate(1);
        run(p, 64);
        const grabbed = p.grab();
        expect(grabbed.phase).toBe('held');
        expect(grabbed.velocity).toBe(0);
        // Held: steps do not move it, moves follow the finger and commit at the midpoint.
        expect(p.step(16).state.position).toBe(grabbed.position);
        p.move(0.3);
        expect(p.state.index).toBe(0);
        p.move(0.7);
        expect(p.state.index).toBe(1);
        p.release(1, 0.004);
        expect(p.state.phase).toBe('flight');
        const first = p.step(16).state;
        expect(first.position).toBeGreaterThan(0.7);
        run(p, 2000);
        expect(p.state).toMatchObject({ position: 1, index: 1, phase: 'rest' });
    });

    it('a navigation while held waits for the release', () => {
        const p = createPosition({ index: 1, speed: 400 });
        p.grab();
        p.navigate(2);
        expect(p.state.phase).toBe('held');
        expect(p.state.target).toBe(2);
        expect(p.step(16).state.position).toBe(1);
    });

    it('jumps instantly and lands reduced-motion releases in speed', () => {
        const p = createPosition({ index: 0, speed: 150, motion: 'reduced' });
        p.jump(3);
        expect(p.state).toMatchObject({ position: 3, index: 3, phase: 'rest' });
        p.grab();
        p.move(3.2);
        p.release(3, 0);
        const { settledAt } = run(p, 1000, 1);
        expect(settledAt).toBeLessThan(
            getSpringSettleTime(getNavSpring(150), 0.001) + 5,
        );
    });

    it('indexAtPosition rounds to the nearest slide', () => {
        expect(indexAtPosition(1.49)).toBe(1);
        expect(indexAtPosition(1.5)).toBe(2);
        expect(indexAtPosition(-0.4)).toBe(-0);
        expect(MOTION_SPRINGS.glide.naturalFrequency).toBe(12);
    });
});

describe('Position.sample', () => {
    it('samples the rest of a flight without moving it', () => {
        const position = createPosition({ index: 0, speed: 400 });
        position.navigate(1);
        const before = position.state;
        const { duration, times, positions } = position.sample(8);
        expect(position.state).toEqual(before);
        expect(positions[0]).toBe(0);
        expect(positions[positions.length - 1]).toBe(1);
        expect(duration).toBeGreaterThan(200);
        // Stepping the engine by the same intervals walks the same samples.
        for (let i = 1; i < positions.length - 1; i++) {
            expect(
                position.step(times[i]! - times[i - 1]!).state.position,
            ).toBeCloseTo(positions[i]!, 10);
        }
    });

    it('is a single sample at rest or while held', () => {
        const position = createPosition({ index: 2, speed: 400 });
        expect(position.sample()).toEqual({
            duration: 0,
            times: [0],
            positions: [2],
        });
        position.grab();
        position.move(2.3);
        expect(position.sample()).toEqual({
            duration: 0,
            times: [0],
            positions: [2.3],
        });
    });
});
