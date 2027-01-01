// Which place each job of a run takes. agility may hold 24 GitHub-hosted jobs at once, main included. So there are 24
// places, and a place runs one job at a time, whichever run it belongs to (the concurrency group in pr.yml and
// main.yml). The plan job asks GitHub what runs and waits in each, and gives its own jobs, the longest first, the place
// that is free soonest. Then a run that comes while another is under way takes the free places first, and waits only
// for what it can't have at once. plan and gate, some seconds each, have no place.
// Two runs planned in the same seconds don't see each other, and may choose the same places: then one waits longer.
export const PLACES = 24;
// A place is never counted as free while its job runs, also when that job takes longer than its `seconds` say.
const LEAST = 30;

/** Asks GitHub about this repository; any answer but a good one is an error.
 * @param {string} path @param {NodeJS.ProcessEnv} [env] @returns {Promise<any>} */
export async function get(path, env = process.env) {
  const answer = await fetch(`${env.GITHUB_API_URL}/repos/${env.GITHUB_REPOSITORY}/${path}`, {
    signal: AbortSignal.timeout(20_000),
    headers: { authorization: `Bearer ${env.GH_TOKEN}`, accept: 'application/vnd.github+json' },
  });
  if (!answer.ok) throw new Error(`${path} answered ${answer.status}`);
  return answer.json();
}

/** The jobs of every run under way but this one. GitHub calls a run pending while one of its jobs waits for a place.
 * @param {(path: string) => Promise<any>} ask @param {number} self
 * @returns {Promise<{ name: string, status: string, started_at: string }[]>} */
export async function underWay(ask, self) {
  const lists = await Promise.all(['in_progress', 'pending', 'queued'].map((status) => (
    ask(`actions/runs?status=${status}&per_page=100`))));
  const runs = new Set(lists.flatMap((list) => list.workflow_runs.map(({ id }) => id)));
  runs.delete(self);
  const each = await Promise.all([...runs].map((id) => ask(`actions/runs/${id}/jobs?filter=latest&per_page=100`)));
  return each.flatMap(({ jobs }) => jobs);
}

/** Seconds until each place is free. The workflows put the place in the job's name: "tests 4 of 13, place 7 / …".
 * @param {{ name: string, status: string, started_at: string }[]} jobs
 * @param {(name: string) => number} seconds how long a job of this name takes @param {number} [now] */
export function untilFree(jobs, seconds, now = Date.now()) {
  const free = Array(PLACES).fill(0);
  for (const { name, status, started_at: start } of jobs) {
    const [, job, place] = /^(.*), place (\d+)( \/ |$)/.exec(name) ?? [];
    if (!(Number(place) <= PLACES) || status === 'completed') continue;
    const gone = status === 'in_progress' ? (now - Date.parse(start)) / 1000 : 0;
    free[Number(place) - 1] += Math.max(seconds(job) - gone, LEAST);
  }
  return free;
}

/** These jobs, in the same order, each with the place where it can start soonest, the longest job first.
 * @template {{ name: string, seconds: number }} Job
 * @param {Job[]} jobs @param {number[]} free @param {number} [from] where to look first among equals, so that runs
 *   planned in the same seconds don't all begin with place 1 */
export function seat(jobs, free, from = 0) {
  const until = [...free], places = new Map(), order = until.map((_, i) => (i + from) % PLACES);
  for (const job of [...jobs].sort((a, b) => b.seconds - a.seconds)) {
    const place = order.reduce((best, next) => (until[next] < until[best] ? next : best));
    until[place] += job.seconds;
    places.set(job, place + 1);
  }
  return jobs.map((job) => ({ ...job, place: /** @type {number} */ (places.get(job)) }));
}
