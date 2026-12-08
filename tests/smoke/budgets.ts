// Performance budgets for the live-site smoke test, in milliseconds. Two lines per phase, the way
// Core Web Vitals rate pages: at or under `good` is the target; over `poor` fails the run; in between
// is reported but doesn't fail, so one slow network moment doesn't raise an alarm
export type Budget = { good: number; poor: number };
export type Rating = "good" | "needs-improvement" | "poor";
export type Measured = { phase: string; ms: number | null; budget: Budget };

export const BUDGETS = {
  // Core Web Vitals (web.dev)
  ttfb: { good: 800, poor: 1800 },
  lcp: { good: 2500, poor: 4000 },
  inp: { good: 200, poor: 500 },
  // Recommend → records is a navigation inside the app, so it gets the LCP thresholds
  recommendToRecords: { good: 2500, poor: 4000 },
  // Nielsen: about 1 s keeps the flow of thought; well past it the click feels ignored
  playToSound: { good: 1000, poor: 2500 },
  // The record is on screen with a loading Play button; same patience as pressing Play
  recordsToPreview: { good: 1000, poor: 2500 },
  // Nielsen's 10 s limit for keeping attention, for the whole flow (Playwright types instantly)
  flow: { good: 5000, poor: 10000 },
} satisfies Record<string, Budget>;

export function rate(ms: number | null, { good, poor }: Budget): Rating {
  if (ms === null) return "poor";
  if (ms <= good) return "good";
  return ms <= poor ? "needs-improvement" : "poor";
}

const VERDICTS: Record<Rating, string> = {
  good: "✅ good",
  "needs-improvement": "⚠️ needs improvement",
  poor: "❌ poor",
};

const seconds = (ms: number) => `${ms / 1000} s`;

// A Markdown table for the workflow run's summary page
export function reportTable(title: string, results: Measured[]): string {
  const rows = results.map(({ phase, ms, budget }) => {
    const measured = ms === null ? "not measured" : `${(ms / 1000).toFixed(2)} s`;
    return `| ${phase} | ${measured} | ≤ ${seconds(budget.good)} | > ${seconds(budget.poor)} | ${VERDICTS[rate(ms, budget)]} |`;
  });
  return [`### ${title}`, "", "| Phase | Measured | Good | Poor | Verdict |", "|---|---:|---:|---:|---|", ...rows, ""].join("\n");
}

// The weekly run only reports: it often lands on an uncached artist and a busy MusicBrainz, and a
// red run nobody has to act on is noise. Runs after a deploy still fail, since that's when a
// change made the site slower. A broken flow (a timeout, a missing record) fails either way
export function checkBudgets(results: Measured[], { reportOnly }: { reportOnly: boolean }) {
  const poor = results.filter((r) => rate(r.ms, r.budget) === "poor").map((r) => r.phase);
  if (!reportOnly) return { failing: poor, warning: null };
  return {
    failing: [],
    warning: poor.length ? `Over the poor threshold (report only): ${poor.join(", ")}` : null,
  };
}
