import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { computeDevilPressTarget } from '../shared/grinchEngine.ts';
import { createGrinchHttpServer } from '../server/localServer.ts';
import { GrinchLocalStore } from '../server/localStore.ts';

async function jsonFetch(
  baseUrl: string,
  route: string,
  options?: {
    method?: string;
    body?: Record<string, unknown>;
    deviceToken?: string;
    adminToken?: string;
  },
) {
  const headers: Record<string, string> = {};
  if (options?.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options?.deviceToken) headers['x-device-token'] = options.deviceToken;
  if (options?.adminToken) headers['Authorization'] = `Bearer ${options.adminToken}`;
  const res = await fetch(`${baseUrl}${route}`, {
    method: options?.method ?? 'GET',
    headers,
    body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    // binary or non-json
  }
  return { status: res.status, json, rawText: text, headers: res.headers };
}

test('Conversion table matches every specified value exactly', () => {
  const expected: Array<[number, number]> = [
    [0, 0],
    [1, 2],
    [10, 2],
    [11, 4],
    [100, 20],
    [123, 26],
    [150, 30],
    [187, 38],
    [200, 40],
    [247, 50],
    [300, 60],
  ];
  for (const [wb, dp] of expected) {
    assert.equal(
      computeDevilPressTarget(wb, 10, 2),
      dp,
      `Wall Balls ${wb} should convert to ${dp} Devil Press`,
    );
  }
});

test('Full 3-trio + TV + Admin workflow, thefts, anti-spoiler, clamp undo, device transfer, and rehearsal isolation', async () => {
  let fakeNow = Date.parse('2026-12-24T12:00:00.000Z');
  const store = new GrinchLocalStore({
    persistPath: null,
    coachPin: 'TESTPIN99',
    nowFn: () => fakeNow,
  });
  const { server, close } = createGrinchHttpServer({ store, apiPrefix: '/api' });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}/api`;

  try {
    // 1. Direct Coach Admin access (simplified without password)
    const adminCheck = await jsonFetch(baseUrl, '/admin/state?mode=live');
    assert.equal(adminCheck.status, 200);
    const adminToken = '';

    // 2. Register 3 trios (Alpha, Beta, Gamma) + 1 zero-rep trio (Zero)
    const devA = 'device-alpha-token-0001';
    const devB = 'device-beta-token-0002';
    const devC = 'device-gamma-token-0003';
    const devZ = 'device-zero-token-0004';

    const regA = await jsonFetch(baseUrl, '/teams/register?mode=live', {
      method: 'POST',
      deviceToken: devA,
      body: { name: 'Alpha', members: ['A1', 'A2', 'A3'], color: '#FFD130', icon: 'gift' },
    });
    const regB = await jsonFetch(baseUrl, '/teams/register?mode=live', {
      method: 'POST',
      deviceToken: devB,
      body: { name: 'Beta', members: ['B1', 'B2', 'B3'], color: '#E03E32', icon: 'tree' },
    });
    const regC = await jsonFetch(baseUrl, '/teams/register?mode=live', {
      method: 'POST',
      deviceToken: devC,
      body: { name: 'Gamma', members: ['C1', 'C2', 'C3'], color: '#34D399', icon: 'star' },
    });
    const regZ = await jsonFetch(baseUrl, '/teams/register?mode=live', {
      method: 'POST',
      deviceToken: devZ,
      body: { name: 'ZeroSquad', members: ['Z1', 'Z2', 'Z3'], color: '#60A5FA', icon: 'bell' },
    });
    assert.equal(regA.status, 201);
    assert.equal(regB.status, 201);
    assert.equal(regC.status, 201);
    assert.equal(regZ.status, 201);

    const idA = String(regA.json.teamId);
    const idB = String(regB.json.teamId);
    const idC = String(regC.json.teamId);
    const idZ = String(regZ.json.teamId);

    // 3. Rehearsal mode isolation check
    const seedRehearsal = await jsonFetch(baseUrl, '/admin/rehearsal/seed?mode=rehearsal', {
      method: 'POST',
      adminToken,
    });
    assert.equal(seedRehearsal.status, 200);
    const liveStateCheck = await jsonFetch(baseUrl, '/state?mode=live');
    assert.equal((liveStateCheck.json.teams as unknown[]).length, 4);

    // 4. Acts 1-3 are open immediately! Start team clock and verify completion timestamps
    const startA = await jsonFetch(baseUrl, `/teams/${idA}/start?mode=live`, {
      method: 'POST',
      deviceToken: devA,
    });
    assert.equal(startA.status, 200);
    fakeNow += 65_000; // 01:05 elapsed

    // Cross-team completion attempt blocked!
    const crossComp = await jsonFetch(baseUrl, `/teams/${idA}/complete-stage?mode=live`, {
      method: 'POST',
      deviceToken: devB,
      body: { stage: 'act1' },
    });
    assert.equal(crossComp.status, 403);

    const compA1 = await jsonFetch(baseUrl, `/teams/${idA}/complete-stage?mode=live`, {
      method: 'POST',
      deviceToken: devA,
      body: { stage: 'act1' },
    });
    assert.equal(compA1.status, 200);
    assert.equal(compA1.json.elapsedMs, 65_000);

    // Coach closes Act 1: Alpha is 'completed', Beta is 'time_capped'
    await jsonFetch(baseUrl, '/admin/phase?mode=live', {
      method: 'POST',
      adminToken,
      body: { action: 'close_act1' },
    });
    const postAct1 = await jsonFetch(baseUrl, '/state?mode=live');
    const postAct1Teams = postAct1.json.teams as Array<{ id: string; act1Status: string; act1ElapsedMs: number | null }>;
    assert.equal(postAct1Teams.find((t) => t.id === idA)?.act1Status, 'completed');
    assert.equal(postAct1Teams.find((t) => t.id === idA)?.act1ElapsedMs, 65_000);
    assert.equal(postAct1Teams.find((t) => t.id === idB)?.act1Status, 'time_capped');

    // 5. Act 2: open, reps, idempotency, undo, ranking ties, simultaneous theft race, expiry, cancel
    await jsonFetch(baseUrl, '/admin/phase?mode=live', {
      method: 'POST',
      adminToken,
      body: { action: 'open_act2' },
    });

    // Alpha adds +10 (same opId sent TWICE -> must count only once!)
    const opA1 = 'op-alpha-10';
    const r1 = await jsonFetch(baseUrl, `/teams/${idA}/act2/reps?mode=live`, {
      method: 'POST',
      deviceToken: devA,
      body: { opId: opA1, delta: 10 },
    });
    const r1Dup = await jsonFetch(baseUrl, `/teams/${idA}/act2/reps?mode=live`, {
      method: 'POST',
      deviceToken: devA,
      body: { opId: opA1, delta: 10 },
    });
    assert.equal(r1.status, 200);
    assert.equal(r1.json.valueAfter, 10);
    assert.equal(r1Dup.status, 200);
    assert.equal(r1Dup.json.duplicate, true);
    assert.equal(r1Dup.json.valueAfter, 10);

    // Alpha adds +5 -> 15, then Undo -> 10, then second Undo -> rejected!
    await jsonFetch(baseUrl, `/teams/${idA}/act2/reps?mode=live`, {
      method: 'POST',
      deviceToken: devA,
      body: { opId: 'op-alpha-5', delta: 5 },
    });
    const undo1 = await jsonFetch(baseUrl, `/teams/${idA}/act2/undo?mode=live`, {
      method: 'POST',
      deviceToken: devA,
      body: { opId: 'op-alpha-undo-1' },
    });
    assert.equal(undo1.status, 200);
    assert.equal(undo1.json.valueAfter, 10);

    const undo2 = await jsonFetch(baseUrl, `/teams/${idA}/act2/undo?mode=live`, {
      method: 'POST',
      deviceToken: devA,
      body: { opId: 'op-alpha-undo-2' },
    });
    assert.equal(undo2.status, 409);

    // Beta also gets 10 -> Tie! Both Alpha and Beta share 1º, Alpha sorted before Beta; Gamma is 3º
    await jsonFetch(baseUrl, `/teams/${idB}/act2/reps?mode=live`, {
      method: 'POST',
      deviceToken: devB,
      body: { opId: 'op-beta-10', delta: 10 },
    });
    await jsonFetch(baseUrl, `/teams/${idC}/act2/reps?mode=live`, {
      method: 'POST',
      deviceToken: devC,
      body: { opId: 'op-gamma-5', delta: 5 },
    });
    const tieState = await jsonFetch(baseUrl, '/state?mode=live');
    const rankedTeams = tieState.json.teams as Array<{ name: string; act2Rank: number; act2Presents: number }>;
    assert.equal(rankedTeams[0].name, 'Alpha');
    assert.equal(rankedTeams[0].act2Rank, 1);
    assert.equal(rankedTeams[1].name, 'Beta');
    assert.equal(rankedTeams[1].act2Rank, 1);
    assert.equal(rankedTeams[2].name, 'Gamma');
    assert.equal(rankedTeams[2].act2Rank, 3);

    // Self-theft blocked
    const selfSteal = await jsonFetch(baseUrl, `/teams/${idA}/act2/steal?mode=live`, {
      method: 'POST',
      deviceToken: devA,
      body: { targetTeamId: idA },
    });
    assert.equal(selfSteal.status, 400);

    // Simultaneous theft race: Alpha & Beta both try to steal Gamma!
    const [raceA, raceB] = await Promise.all([
      jsonFetch(baseUrl, `/teams/${idA}/act2/steal?mode=live`, {
        method: 'POST',
        deviceToken: devA,
        body: { targetTeamId: idC },
      }),
      jsonFetch(baseUrl, `/teams/${idB}/act2/steal?mode=live`, {
        method: 'POST',
        deviceToken: devB,
        body: { targetTeamId: idC },
      }),
    ]);
    const winner = raceA.status === 200 ? { id: idA, dev: devA, res: raceA } : { id: idB, dev: devB, res: raceB };
    const loser = raceA.status === 200 ? { id: idB, dev: devB, res: raceB } : { id: idA, dev: devA, res: raceA };
    assert.equal(winner.res.status, 200);
    assert.equal(loser.res.status, 409);
    assert.equal(loser.res.json.code, 'TARGET_ALREADY_STOLEN');

    // Target Gamma is locked on the server!
    const gammaBlocked = await jsonFetch(baseUrl, `/teams/${idC}/act2/reps?mode=live`, {
      method: 'POST',
      deviceToken: devC,
      body: { opId: 'op-gamma-blocked', delta: 1 },
    });
    assert.equal(gammaBlocked.status, 423);

    // Refreshing state halfway through (30s elapsed) preserves original expiresAt!
    const origExpiresAt = String(winner.res.json.expiresAt);
    fakeNow += 30_000;
    const midTheftState = await jsonFetch(baseUrl, '/state?mode=live');
    const activeThefts = midTheftState.json.activeThefts as Array<{ expiresAt: string }>;
    assert.equal(activeThefts.length, 1);
    assert.equal(activeThefts[0].expiresAt, origExpiresAt);

    // Loser preserved its steal right and can steal the winner right now!
    const loserSecondTry = await jsonFetch(baseUrl, `/teams/${loser.id}/act2/steal?mode=live`, {
      method: 'POST',
      deviceToken: loser.dev,
      body: { targetTeamId: winner.id },
    });
    assert.equal(loserSecondTry.status, 200);
    const secondTheftId = String(loserSecondTry.json.theftId);

    // Coach cancels the second theft -> winner unlocked immediately
    const cancelRes = await jsonFetch(baseUrl, `/admin/thefts/${secondTheftId}/cancel?mode=live`, {
      method: 'POST',
      adminToken,
      body: { refundSteal: false },
    });
    assert.equal(cancelRes.status, 200);

    // Advance 31s more -> first theft on Gamma expires automatically (61s total) -> Gamma unlocked!
    fakeNow += 31_000;
    const gammaUnlocked = await jsonFetch(baseUrl, `/teams/${idC}/act2/reps?mode=live`, {
      method: 'POST',
      deviceToken: devC,
      body: { opId: 'op-gamma-after-expire', delta: 5 },
    });
    assert.equal(gammaUnlocked.status, 200);
    assert.equal(gammaUnlocked.json.valueAfter, 10);

    // Coach closes Act 2 -> freezes totals & blocks further Act 2 reps
    await jsonFetch(baseUrl, '/admin/phase?mode=live', {
      method: 'POST',
      adminToken,
      body: { action: 'close_act2' },
    });
    const afterCloseAct2 = await jsonFetch(baseUrl, `/teams/${idA}/act2/reps?mode=live`, {
      method: 'POST',
      deviceToken: devA,
      body: { opId: 'op-after-close', delta: 1 },
    });
    assert.equal(afterCloseAct2.status, 409);

    // Admin corrects Alpha's Act 2 total to 11 (preview target = 4) and Beta to 15 (preview target = 4)
    // and Gamma to 10 (preview target = 2), Zero stays 0 (preview target = 0)
    await jsonFetch(baseUrl, `/admin/teams/${idA}/correct?mode=live`, {
      method: 'POST',
      adminToken,
      body: { act: 2, value: 11, reason: 'Conferência manual' },
    });
    await jsonFetch(baseUrl, `/admin/teams/${idB}/correct?mode=live`, {
      method: 'POST',
      adminToken,
      body: { act: 2, value: 15, reason: 'Conferência manual' },
    });

    // 6. Act 3 + False Ending + Anti-Spoiler verification
    await jsonFetch(baseUrl, '/admin/phase?mode=live', {
      method: 'POST',
      adminToken,
      body: { action: 'open_act3' },
    });
    await jsonFetch(baseUrl, `/teams/${idA}/complete-stage?mode=live`, {
      method: 'POST',
      deviceToken: devA,
      body: { stage: 'act3' },
    });
    await jsonFetch(baseUrl, '/admin/phase?mode=live', {
      method: 'POST',
      adminToken,
      body: { action: 'close_act3' },
    });

    // STRICT ANTI-SPOILER CHECK on public API & gated media before reveal!
    const falseEndingState = await jsonFetch(baseUrl, '/state?mode=live', { deviceToken: devA });
    const loweredPayload = falseEndingState.rawText.toLowerCase();
    for (const forbidden of ['devil', 'act4', 'ato 4', 'arrependeu', 'devolvam', 'bonusstage', 'revealed']) {
      assert.ok(
        !loweredPayload.includes(forbidden),
        `Public pre-reveal payload must NOT contain "${forbidden}"`,
      );
    }
    assert.equal((falseEndingState.json.closingCard as { headline: string }).headline, '🎄 FELIZ NATAL!');

    const artBeforeReveal = await fetch(`${baseUrl}/media/stage-art?mode=live`);
    assert.equal(artBeforeReveal.status, 404);

    // Starting Act 4 BEFORE Reveal must be blocked!
    const prematureStart = await jsonFetch(baseUrl, '/admin/phase?mode=live', {
      method: 'POST',
      adminToken,
      body: { action: 'start_act4' },
    });
    assert.equal(prematureStart.status, 409);

    // 7. Moment 1: Coach reveals Secret Act (supports both locked preview and 1-click start)
    const rev1 = await jsonFetch(baseUrl, '/admin/reveal?mode=live', {
      method: 'POST',
      adminToken,
      body: { confirm: true, startImmediately: false },
    });
    assert.equal(rev1.status, 200);
    assert.equal(rev1.json.alreadyRevealed, false);

    // Repeating reveal must be idempotent
    const rev2 = await jsonFetch(baseUrl, '/admin/reveal?mode=live', {
      method: 'POST',
      adminToken,
      body: { confirm: true, startImmediately: false },
    });
    assert.equal(rev2.status, 200);
    assert.equal(rev2.json.alreadyRevealed, true);

    // Server-gated artwork now returns 200 image/jpeg!
    const artAfterReveal = await fetch(`${baseUrl}/media/stage-art?mode=live`);
    assert.equal(artAfterReveal.status, 200);
    assert.equal(artAfterReveal.headers.get('content-type'), 'image/jpeg');

    // Counting is STILL locked during bonus_preview!
    const lockedDrop = await jsonFetch(baseUrl, `/teams/${idA}/bonus/reps?mode=live`, {
      method: 'POST',
      deviceToken: devA,
      body: { opId: 'op-locked-act4', delta: -1 },
    });
    assert.equal(lockedDrop.status, 409);

    // 8. Moment 2: Coach starts Act 4
    await jsonFetch(baseUrl, '/admin/phase?mode=live', {
      method: 'POST',
      adminToken,
      body: { action: 'start_act4' },
    });

    // ZeroSquad (target = 0) can complete immediately!
    const zeroFinish = await jsonFetch(baseUrl, `/teams/${idZ}/complete-stage?mode=live`, {
      method: 'POST',
      deviceToken: devZ,
      body: { stage: 'bonus' },
    });
    assert.equal(zeroFinish.status, 200);
    assert.equal(zeroFinish.json.finishOrder, 1);

    // Alpha has target = 4 (from 11 WB):
    // -1 -> remaining 3
    // -5 -> clamped to 0 (appliedDelta = -3!)
    // Undo -> restores EXACTLY 3!
    const aDrop1 = await jsonFetch(baseUrl, `/teams/${idA}/bonus/reps?mode=live`, {
      method: 'POST',
      deviceToken: devA,
      body: { opId: 'a4-1', delta: -1 },
    });
    assert.equal(aDrop1.json.valueAfter, 3);

    // Cannot complete while remaining = 3
    const earlyDone = await jsonFetch(baseUrl, `/teams/${idA}/complete-stage?mode=live`, {
      method: 'POST',
      deviceToken: devA,
      body: { stage: 'bonus' },
    });
    assert.equal(earlyDone.status, 409);

    const aDropClamp = await jsonFetch(baseUrl, `/teams/${idA}/bonus/reps?mode=live`, {
      method: 'POST',
      deviceToken: devA,
      body: { opId: 'a4-2', delta: -5 },
    });
    assert.equal(aDropClamp.json.valueAfter, 0);
    assert.equal(aDropClamp.json.appliedDelta, -3);

    const aUndoClamp = await jsonFetch(baseUrl, `/teams/${idA}/bonus/undo?mode=live`, {
      method: 'POST',
      deviceToken: devA,
      body: { opId: 'a4-undo' },
    });
    assert.equal(aUndoClamp.status, 200);
    assert.equal(aUndoClamp.json.valueAfter, 3);

    // Device Transfer mid-Act 4 without losing progress!
    const transferRes = await jsonFetch(baseUrl, `/admin/teams/${idA}/transfer?mode=live`, {
      method: 'POST',
      adminToken,
    });
    assert.equal(transferRes.status, 200);
    const newTransferCode = String(transferRes.json.transferCode);

    // Old device is now blocked and notified
    const oldDevState = await jsonFetch(baseUrl, `/state?mode=live&lastTeamId=${idA}`, {
      deviceToken: devA,
    });
    assert.equal(oldDevState.json.myTeamId, null);
    assert.equal(oldDevState.json.deviceTransferred, true);

    // New device claims Alpha via transferCode and finishes remaining 3!
    const devA2 = 'device-alpha-replacement-9999';
    const claimRes = await jsonFetch(baseUrl, '/teams/claim?mode=live', {
      method: 'POST',
      deviceToken: devA2,
      body: { transferCode: newTransferCode },
    });
    assert.equal(claimRes.status, 200);

    await jsonFetch(baseUrl, `/teams/${idA}/bonus/reps?mode=live`, {
      method: 'POST',
      deviceToken: devA2,
      body: { opId: 'a4-finish-drop', delta: -5 },
    });
    const alphaDone = await jsonFetch(baseUrl, `/teams/${idA}/complete-stage?mode=live`, {
      method: 'POST',
      deviceToken: devA2,
      body: { stage: 'bonus' },
    });
    assert.equal(alphaDone.status, 200);
    assert.equal(alphaDone.json.finishOrder, 2);

    // Coach closes Act 4 while Beta still has remaining = 4 -> preserved as time_capped!
    await jsonFetch(baseUrl, '/admin/phase?mode=live', {
      method: 'POST',
      adminToken,
      body: { action: 'close_act4' },
    });
    const finalState = await jsonFetch(baseUrl, '/state?mode=live');
    const finalBonus = (finalState.json.bonusStage as {
      teams: Array<{ teamId: string; status: string; remaining: number; finishOrder: number | null }>;
    }).teams;
    const betaFinal = finalBonus.find((t) => t.teamId === idB)!;
    assert.equal(betaFinal.status, 'time_capped');
    assert.equal(betaFinal.remaining, 4);
    assert.equal(betaFinal.finishOrder, null);
  } finally {
    close();
  }
});

test('Public production bundles (Athlete & TV) contain ZERO Act 4 spoiler strings or artwork', () => {
  const distAssetsDir = path.resolve('dist/assets');
  if (!fs.existsSync(distAssetsDir)) {
    assert.fail('Run npm run build before running bundle anti-spoiler verification.');
  }

  // Verify secret artwork is NOT in dist/
  assert.equal(fs.existsSync(path.resolve('dist/bode4.jpg')), false);
  assert.equal(fs.existsSync(path.resolve('dist/secret-art.jpg')), false);

  const files = fs.readdirSync(distAssetsDir).filter((f) => f.endsWith('.js'));
  const publicFiles = files.filter((f) => !f.toLowerCase().includes('adminpanel'));
  assert.ok(publicFiles.length > 0, 'Expected public JS chunks in dist/assets');

  const forbiddenTerms = [
    'devil press',
    'devolvam os presentes',
    'o grinch se arrependeu',
    'revelar ato secreto',
    'hora de devolver os presentes',
    'ato 4',
    'double db devil',
  ];

  for (const file of publicFiles) {
    const content = fs.readFileSync(path.join(distAssetsDir, file), 'utf8').toLowerCase();
    for (const term of forbiddenTerms) {
      assert.ok(
        !content.includes(term),
        `Public bundle ${file} must NOT contain spoiler term "${term}"`,
      );
    }
  }
});
