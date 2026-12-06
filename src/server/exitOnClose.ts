import type { IncomingMessage, ServerResponse } from 'node:http';

/**
 * Each open app window keeps one connection here. When the last one closes
 * (and none reconnects within the grace period), the server stops itself.
 */
export function createAliveHandler(onAllClosed: () => void, graceMs = 10000) {
  let open = 0;
  let timer: NodeJS.Timeout | null = null;

  return (req: IncomingMessage, res: ServerResponse): void => {
    if (timer) clearTimeout(timer);
    timer = null;
    open += 1;
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
    res.write('retry: 2000\n\n');
    const beat = setInterval(() => res.write(': ping\n\n'), 25000);
    res.on('close', () => {
      clearInterval(beat);
      open -= 1;
      if (open === 0) timer = setTimeout(onAllClosed, graceMs);
    });
  };
}
