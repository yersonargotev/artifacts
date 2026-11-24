// Measures how long an artifact takes to open, from the tap or swipe that chose it to the WebView's load. A build started with EXPO_PUBLIC_OPEN_TIMING=1 logs one line per open; any other build records nothing.
const enabled = process.env.EXPO_PUBLIC_OPEN_TIMING === '1';

type Via = 'tap' | 'swipe';
export type OpenMark = 'mount' | 'granted' | 'loadStart' | 'loaded' | 'failed';

let chosen: { via: Via; at: number } | undefined;

export function markChosen(via: Via) {
  if (enabled) chosen = { via, at: performance.now() };
}

export type OpenTrace = { mark: (name: OpenMark) => void };

const silent: OpenTrace = { mark: () => {} };

export function startOpen(artifactId: string): OpenTrace {
  if (!enabled) return silent;
  const now = performance.now();
  const origin = chosen ?? { via: 'mount' as const, at: now };
  chosen = undefined;
  const marks: Partial<Record<OpenMark, number>> = {};
  const trace: OpenTrace = {
    mark: (name) => {
      if (marks[name] !== undefined || marks.loaded !== undefined || marks.failed !== undefined) return;
      marks[name] = Math.round(performance.now() - origin.at);
      if (name === 'loaded' || name === 'failed') console.log(`[open-timing] ${JSON.stringify({ artifactId, via: origin.via, ...marks })}`);
    },
  };
  trace.mark('mount');
  return trace;
}
