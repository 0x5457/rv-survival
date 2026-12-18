// Headless simulation throughput benchmark (dev tool).
import { performance } from 'node:perf_hooks';
import { createWorld } from '../src/core/init';
import { SimHost } from '../src/core/sim';

const host = new SimHost(createWorld());
for (let i = 0; i < 600; i++) host.step(); // warm-up (settle + JIT)
const N = 60 * 240; // 4 simulated minutes
const t0 = performance.now();
for (let i = 0; i < N; i++) host.step();
const ms = performance.now() - t0;
console.log(
  JSON.stringify({
    steps: N,
    totalMs: +ms.toFixed(1),
    msPerTick: +(ms / N).toFixed(3),
    ticksPerSec: Math.round(N / (ms / 1000)),
    budgetNote: '60 Hz budget = 16.67 ms/frame; sim tick budget target < 1.5 ms',
  }),
);
