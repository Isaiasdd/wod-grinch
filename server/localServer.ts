import fs from 'node:fs';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { EventMode } from '../shared/grinchEngine.ts';
import { GrinchLocalStore, type ApiResult } from './localStore.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SECRET_ART_PATH = path.join(__dirname, 'secret-art.jpg');

function parseMode(url: URL): EventMode {
  return url.searchParams.get('mode') === 'rehearsal' ? 'rehearsal' : 'live';
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return {};
  }
}

export function createGrinchHttpServer(options?: {
  store?: GrinchLocalStore;
  apiPrefix?: string;
}) {
  const store =
    options?.store ??
    new GrinchLocalStore({
      persistPath: path.join(__dirname, 'data', 'grinch-state.json'),
    });
  const apiPrefix = options?.apiPrefix ?? '/api';
  const sseClients: Record<EventMode, Set<ServerResponse>> = {
    live: new Set(),
    rehearsal: new Set(),
  };

  function broadcastUpdate(mode: EventMode): void {
    const payload = `data: ${JSON.stringify({ type: 'sync', mode, ts: Date.now() })}\n\n`;
    for (const res of sseClients[mode]) {
      try {
        res.write(payload);
      } catch {
        sseClients[mode].delete(res);
      }
    }
  }

  function sendJson(res: ServerResponse, result: ApiResult): void {
    res.writeHead(result.status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-device-token, apikey',
      'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
    });
    res.end(JSON.stringify(result.body));
    if (result.mutatedMode) {
      broadcastUpdate(result.mutatedMode);
    }
  }

  const server = http.createServer(async (req, res) => {
    const method = req.method ?? 'GET';
    const originHost = req.headers.host ?? '127.0.0.1:8787';
    const url = new URL(req.url ?? '/', `http://${originHost}`);

    if (method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-device-token, apikey',
        'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
      });
      res.end();
      return;
    }

    let route = url.pathname;
    if (route.startsWith(apiPrefix)) {
      route = route.slice(apiPrefix.length) || '/';
    }

    const mode = parseMode(url);
    const deviceToken = (req.headers['x-device-token'] as string | undefined) ?? null;
    const authHeader = (req.headers['authorization'] as string | undefined) ?? '';
    const adminToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;

    // SSE realtime stream
    if (method === 'GET' && route === '/events') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'Access-Control-Allow-Origin': '*',
      });
      res.write(`data: ${JSON.stringify({ type: 'connected', mode })}\n\n`);
      sseClients[mode].add(res);
      req.on('close', () => {
        sseClients[mode].delete(res);
      });
      return;
    }

    // Server-gated Act 4 mascot artwork (404 before reveal!)
    if (method === 'GET' && route === '/media/stage-art') {
      if (!store.isRevealed(mode)) {
        res.writeHead(404, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
          'Access-Control-Allow-Origin': '*',
        });
        res.end(JSON.stringify({ error: 'Not found' }));
        return;
      }
      try {
        const img = fs.readFileSync(SECRET_ART_PATH);
        res.writeHead(200, {
          'Content-Type': 'image/jpeg',
          'Cache-Control': 'no-store',
          'Access-Control-Allow-Origin': '*',
        });
        res.end(img);
      } catch {
        res.writeHead(404).end();
      }
      return;
    }

    // Public state
    if (method === 'GET' && route === '/state') {
      const claimedTeamId = url.searchParams.get('lastTeamId');
      return sendJson(res, store.getPublicState(mode, deviceToken, claimedTeamId, apiPrefix));
    }

    // Public team registration & claim
    if (method === 'POST' && route === '/teams/register') {
      const body = await readJsonBody(req);
      return sendJson(res, store.registerTeam(mode, deviceToken, body, false));
    }
    if (method === 'POST' && route === '/teams/claim') {
      const body = await readJsonBody(req);
      return sendJson(res, store.claimTeam(mode, deviceToken, body));
    }

    // Athlete actions on own team
    const startTeamMatch = route.match(/^\/teams\/([^/]+)\/start$/);
    if (method === 'POST' && startTeamMatch) {
      return sendJson(res, store.startTeam(mode, startTeamMatch[1], deviceToken));
    }

    const act2RepsMatch = route.match(/^\/teams\/([^/]+)\/act2\/reps$/);
    if (method === 'POST' && act2RepsMatch) {
      const body = await readJsonBody(req);
      return sendJson(
        res,
        store.recordAct2Reps(
          mode,
          act2RepsMatch[1],
          deviceToken,
          String(body.opId ?? ''),
          Number(body.delta),
        ),
      );
    }

    const act2UndoMatch = route.match(/^\/teams\/([^/]+)\/act2\/undo$/);
    if (method === 'POST' && act2UndoMatch) {
      const body = await readJsonBody(req);
      return sendJson(
        res,
        store.undoLastAction(mode, act2UndoMatch[1], deviceToken, String(body.opId ?? ''), 2),
      );
    }

    const act2StealMatch = route.match(/^\/teams\/([^/]+)\/act2\/steal$/);
    if (method === 'POST' && act2StealMatch) {
      const body = await readJsonBody(req);
      return sendJson(
        res,
        store.startTheft(mode, act2StealMatch[1], String(body.targetTeamId ?? ''), deviceToken),
      );
    }

    const bonusRepsMatch = route.match(/^\/teams\/([^/]+)\/bonus\/reps$/);
    if (method === 'POST' && bonusRepsMatch) {
      const body = await readJsonBody(req);
      return sendJson(
        res,
        store.recordAct4Reps(
          mode,
          bonusRepsMatch[1],
          deviceToken,
          String(body.opId ?? ''),
          Number(body.delta),
        ),
      );
    }

    const bonusUndoMatch = route.match(/^\/teams\/([^/]+)\/bonus\/undo$/);
    if (method === 'POST' && bonusUndoMatch) {
      const body = await readJsonBody(req);
      return sendJson(
        res,
        store.undoLastAction(mode, bonusUndoMatch[1], deviceToken, String(body.opId ?? ''), 4),
      );
    }

    const completeMatch = route.match(/^\/teams\/([^/]+)\/complete-stage$/);
    if (method === 'POST' && completeMatch) {
      const body = await readJsonBody(req);
      const stage = body.stage as 'act1' | 'act2' | 'act3' | 'bonus';
      return sendJson(res, store.completeStage(mode, completeMatch[1], deviceToken, stage));
    }

    // Admin login/logout
    if (method === 'POST' && route === '/admin/login') {
      const body = await readJsonBody(req);
      return sendJson(res, store.adminLogin(String(body.pin ?? '')));
    }
    if (method === 'POST' && route === '/admin/logout') {
      return sendJson(res, store.adminLogout(adminToken));
    }

    // Simplified Coach Admin routes (direct access, no password required)
    if (route.startsWith('/admin/')) {
      if (method === 'GET' && route === '/admin/state') {
        return sendJson(res, store.getAdminState(mode));
      }
      if (method === 'POST' && route === '/admin/phase') {
        const body = await readJsonBody(req);
        return sendJson(
          res,
          store.adminPhaseTransition(
            mode,
            body.action as Parameters<GrinchLocalStore['adminPhaseTransition']>[1],
          ),
        );
      }
      if (method === 'POST' && route === '/admin/conversion') {
        const body = await readJsonBody(req);
        return sendJson(
          res,
          store.adminUpdateConversion(mode, Number(body.groupSize), Number(body.repsPerGroup)),
        );
      }
      if (method === 'POST' && route === '/admin/reveal') {
        const body = await readJsonBody(req);
        if (body.confirm !== true) {
          return sendJson(res, { status: 400, body: { ok: false, error: 'Confirmação obrigatória.' } });
        }
        const startImmediately = body.startImmediately !== false;
        return sendJson(res, store.adminRevealSecret(mode, startImmediately));
      }
      if (method === 'POST' && route === '/admin/reveal/skip-animation') {
        const body = await readJsonBody(req);
        return sendJson(res, store.adminSetSkipTvAnimation(mode, Boolean(body.skip)));
      }
      if (method === 'POST' && route === '/admin/teams') {
        const body = await readJsonBody(req);
        return sendJson(res, store.registerTeam(mode, null, body, true));
      }

      const adminTeamMatch = route.match(/^\/admin\/teams\/([^/]+)$/);
      if (adminTeamMatch) {
        if (method === 'PATCH') {
          const body = await readJsonBody(req);
          return sendJson(res, store.adminEditTeam(mode, adminTeamMatch[1], body));
        }
        if (method === 'DELETE') {
          return sendJson(res, store.adminDeleteTeam(mode, adminTeamMatch[1]));
        }
      }

      const transferMatch = route.match(/^\/admin\/teams\/([^/]+)\/transfer$/);
      if (method === 'POST' && transferMatch) {
        return sendJson(res, store.adminTransferDevice(mode, transferMatch[1]));
      }

      const reopenMatch = route.match(/^\/admin\/teams\/([^/]+)\/reopen$/);
      if (method === 'POST' && reopenMatch) {
        const body = await readJsonBody(req);
        return sendJson(res, store.adminReopenTeam(mode, reopenMatch[1], Number(body.act) as 1 | 2 | 3 | 4));
      }

      const correctMatch = route.match(/^\/admin\/teams\/([^/]+)\/correct$/);
      if (method === 'POST' && correctMatch) {
        const body = await readJsonBody(req);
        return sendJson(
          res,
          store.adminCorrectCount(
            mode,
            correctMatch[1],
            Number(body.act) as 2 | 4,
            Number(body.value),
            String(body.reason ?? ''),
          ),
        );
      }

      const cancelTheftMatch = route.match(/^\/admin\/thefts\/([^/]+)\/cancel$/);
      if (method === 'POST' && cancelTheftMatch) {
        const body = await readJsonBody(req);
        return sendJson(
          res,
          store.adminCancelTheft(mode, cancelTheftMatch[1], Boolean(body.refundSteal)),
        );
      }

      if (method === 'POST' && route === '/admin/rehearsal/seed') {
        if (mode !== 'rehearsal') {
          return sendJson(res, {
            status: 400,
            body: { ok: false, error: 'Trios fictícios só podem ser criados no modo ensaio.' },
          });
        }
        return sendJson(res, store.adminSeedRehearsal());
      }

      if (method === 'POST' && route === '/admin/reset') {
        const body = await readJsonBody(req);
        return sendJson(res, store.adminResetEvent(mode, String(body.confirmText ?? '')));
      }
    }

    sendJson(res, { status: 404, body: { ok: false, error: 'Rota não encontrada.' } });
  });

  // Periodic theft expiration tick so clients get notified automatically at 0s
  const expireTimer = setInterval(() => {
    if (store.expireThefts('live') > 0) broadcastUpdate('live');
    if (store.expireThefts('rehearsal') > 0) broadcastUpdate('rehearsal');
  }, 1000);
  expireTimer.unref();

  return { server, store, close: () => { clearInterval(expireTimer); server.close(); } };
}

// Direct CLI execution
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const port = Number(process.env.PORT ?? 8787);
  const { server } = createGrinchHttpServer();
  server.listen(port, '127.0.0.1', () => {
    console.log(`[grinch-local-server] listening on http://127.0.0.1:${port}/api (PIN: ${process.env.GRINCH_COACH_PIN ?? 'ECHO2026'})`);
  });
}
