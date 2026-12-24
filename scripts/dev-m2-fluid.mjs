// For this draft only: a job of its own for the same measurement (dev-measure-again.test.mjs), on another machine.
process.env.MEASURE_MINUTES = '13';
await import('./dev-measure-again.test.mjs');
export {};
