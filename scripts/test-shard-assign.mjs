/**
 * Pure shard assignment, importable without running any tests.
 *
 * assignShards(files, timings, total, overhead) returns `total` arrays of files.
 * With timings (a { path: seconds } object) it deals greedy longest-processing
 * time first: weight desc then path asc, each file to the shard with the least
 * load, ties to the lowest index. A file missing from timings weighs the median
 * of the known timings for files in the input (1 if none are known). Every
 * file also carries `overhead` seconds (default 0), the fixed cost of starting
 * a test file that its test durations do not include. With timings null or
 * undefined it deals the sorted files round-robin.
 */
export function assignShards(files, timings, total, overhead = 0) {
  const sorted = [...files].sort();
  const shards = Array.from({ length: total }, () => []);
  if (!timings) {
    sorted.forEach((file, i) => shards[i % total].push(file));
    return shards;
  }
  const known = sorted
    .filter((f) => Number.isFinite(timings[f]))
    .map((f) => timings[f])
    .sort((a, b) => a - b);
  const mid = known.length >> 1;
  const median = known.length === 0 ? 1 : known.length % 2 ? known[mid] : (known[mid - 1] + known[mid]) / 2;
  const weight = (f) => (Number.isFinite(timings[f]) ? timings[f] : median) + overhead;
  const order = sorted
    .map((file) => ({ file, w: weight(file) }))
    .sort((a, b) => b.w - a.w || (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
  const load = new Array(total).fill(0);
  for (const { file, w } of order) {
    let best = 0;
    for (let i = 1; i < total; i++) if (load[i] < load[best]) best = i;
    shards[best].push(file);
    load[best] += w;
  }
  return shards;
}
