import { app } from './app';
import type { Bindings } from './env';

// Worker entry (thin adapter). Static assets are served by Workers assets;
// only /api/* reaches this handler (see run_worker_first in wrangler.jsonc).
export default {
  fetch: app.fetch,
} satisfies ExportedHandler<Bindings>;
