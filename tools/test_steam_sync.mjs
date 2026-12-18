import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

import * as workerEntry from '../worker.js';
import {
  STEAM_ID64_BASE,
  FORCE_COOLDOWN_MS,
  ERROR_FORCE_COOLDOWN_MS,
  parseSteamInput,
  extractUnlockedMap,
  handleSteamAchievementsRequest,
} from '../worker-steam.js';

const workerDefault = workerEntry.default;

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function createMockCache() {
  const store = new Map();
  return {
    store,
    async match(req) {
      const hit = store.get(req.url);
      return hit ? hit.clone() : undefined;
    },
    async put(req, res) {
      store.set(req.url, res.clone());
    },
  };
}

function makeJsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

test('parseSteamInput 支持 SteamID64、好友代码、SteamID3、主页链接与自定义名', () => {
  const validId = (STEAM_ID64_BASE + 123456789n).toString();

  assert.deepEqual(parseSteamInput(validId), {
    ok: true,
    kind: 'steamid',
    steamId: validId,
  });

  assert.deepEqual(parseSteamInput('123456789'), {
    ok: true,
    kind: 'friend_code',
    steamId: validId,
  });

  assert.deepEqual(parseSteamInput('[U:1:123456789]'), {
    ok: true,
    kind: 'steamid3',
    steamId: validId,
  });

  assert.deepEqual(
    parseSteamInput(`https://steamcommunity.com/profiles/${validId}/stats/4115450/achievements/`),
    { ok: true, kind: 'profile_url', steamId: validId }
  );

  assert.deepEqual(parseSteamInput('steamcommunity.com/id/Soul_Player-01/'), {
    ok: true,
    kind: 'vanity_url',
    vanity: 'Soul_Player-01',
  });

  assert.deepEqual(parseSteamInput('Soul_Player-01'), {
    ok: true,
    kind: 'vanity',
    vanity: 'Soul_Player-01',
  });

  // 兼容从 Steam 好友页或聊天复制出的带标签好友代码/SteamID
  assert.deepEqual(parseSteamInput('好友代码：123456789'), {
    ok: true,
    kind: 'friend_code',
    steamId: validId,
  });
  assert.deepEqual(parseSteamInput('您的好友代码: 123456789'), {
    ok: true,
    kind: 'friend_code',
    steamId: validId,
  });
  assert.deepEqual(parseSteamInput('Friend Code: 123456789'), {
    ok: true,
    kind: 'friend_code',
    steamId: validId,
  });
  assert.deepEqual(parseSteamInput(`SteamID: ${validId}`), {
    ok: true,
    kind: 'steamid',
    steamId: validId,
  });
});

test('parseSteamInput 拒绝无效链接、错位数字和非法字符', () => {
  for (const bad of [
    '',
    '   ',
    'https://example.com/profiles/76561198000000000',
    'https://steamcommunity.com/groups/test',
    'https://steamcommunity.com/profiles/12345',
    '123456789012', // 12 位错位数字
    '好友代码：123456789012', // 带标签但位数非法
    '99999999999999999', // 超出 SteamID64 个人账号范围
    '0',
    'bad name with spaces',
    'a',
    'x'.repeat(201),
  ]) {
    const res = parseSteamInput(bad);
    assert.equal(res.ok, false, `应当拒绝输入: ${bad}`);
    assert.equal(res.error, 'invalid_input');
  }
});

test('extractUnlockedMap 仅保留已解锁成就并过滤非法字段', () => {
  const unlocked = extractUnlockedMap({
    achievements: [
      { apiname: 'ACH_001', achieved: 1, unlocktime: 1765900123.9 },
      { apiname: 'ACH_002', achieved: 0, unlocktime: 1765900123 },
      { apiname: 'ACH_003', achieved: 1, unlocktime: 0 },
      { apiname: 'BAD NAME WITH SPACE', achieved: 1, unlocktime: 1765900123 },
    ],
  });
  assert.deepEqual({ ...unlocked }, {
    ACH_001: 1765900123,
    ACH_003: 0,
  });
});

test('Worker 校验方法、密钥和入参，且不泄露密钥', async () => {
  const postRes = await handleSteamAchievementsRequest(
    new Request('https://pbz.arieszhou.com/api/steam/achievements?id=123', { method: 'POST' }),
    { STEAM_API_KEY: 'dummy-secret-key' },
    null
  );
  assert.equal(postRes.status, 405);
  assert.equal(postRes.headers.get('allow'), 'GET');

  const noKeyRes = await handleSteamAchievementsRequest(
    new Request('https://pbz.arieszhou.com/api/steam/achievements?id=123'),
    {},
    null
  );
  assert.equal(noKeyRes.status, 503);
  const noKeyBody = await noKeyRes.json();
  assert.equal(noKeyBody.error, 'service_unconfigured');

  const badIdRes = await handleSteamAchievementsRequest(
    new Request('https://pbz.arieszhou.com/api/steam/achievements?id=https://evil.test/id/foo'),
    { STEAM_API_KEY: 'dummy-secret-key' },
    null
  );
  assert.equal(badIdRes.status, 400);
  const badIdBody = await badIdRes.json();
  assert.equal(badIdBody.error, 'invalid_input');

  const crossSiteRes = await handleSteamAchievementsRequest(
    new Request('https://pbz.arieszhou.com/api/steam/achievements?id=123', {
      headers: { 'Sec-Fetch-Site': 'cross-site' },
    }),
    { STEAM_API_KEY: 'dummy-secret-key' },
    null
  );
  assert.equal(crossSiteRes.status, 403);
  assert.equal((await crossSiteRes.json()).error, 'forbidden');
});

test('Worker 正常同步、60 秒边缘缓存命中与 force=1 15 秒冷却节流', async () => {
  const validId = (STEAM_ID64_BASE + 98765n).toString();
  const cache = createMockCache();
  let calls = 0;

  const mockFetch = async url => {
    calls++;
    if (url.includes('GetPlayerAchievements')) {
      return makeJsonResponse({
        playerstats: {
          steamID: validId,
          success: true,
          achievements: [
            { apiname: 'ACH_001', achieved: 1, unlocktime: 1765900000 },
            { apiname: 'ACH_002', achieved: 0, unlocktime: 0 },
          ],
        },
      });
    }
    if (url.includes('GetPlayerSummaries')) {
      return makeJsonResponse({
        response: {
          players: [{ steamid: validId, personaname: '魂', communityvisibilitystate: 3 }],
        },
      });
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const t0 = 1765944000000;
  // 首次请求：MISS 并写入 60s 边缘缓存，对外返回 no-store
  const first = await handleSteamAchievementsRequest(
    new Request(`https://pbz.arieszhou.com/api/steam/achievements?id=${validId}`),
    { STEAM_API_KEY: 'secret-value-xyz' },
    null,
    { fetchImpl: mockFetch, cache, now: () => t0 }
  );
  assert.equal(first.status, 200);
  assert.equal(first.headers.get('cache-control'), 'no-store');
  assert.equal(first.headers.get('x-pbz-cache'), 'MISS');
  assert.equal(calls, 2);
  const firstBody = await first.json();
  assert.deepEqual(firstBody, {
    steamId: validId,
    personaName: '魂',
    fetchedAt: t0,
    unlocked: { ACH_001: 1765900000 },
  });

  // 确认边缘缓存条目标记了 max-age=60
  const cachedEntry = [...cache.store.values()][0];
  assert.equal(cachedEntry.headers.get('cache-control'), 'public, max-age=60');

  // 第二次请求（传好友代码）：规范化到同一 steamId，命中缓存不请求上游
  const second = await handleSteamAchievementsRequest(
    new Request('https://pbz.arieszhou.com/api/steam/achievements?id=98765'),
    { STEAM_API_KEY: 'secret-value-xyz' },
    null,
    { fetchImpl: mockFetch, cache, now: () => t0 + 10000 }
  );
  assert.equal(second.status, 200);
  assert.equal(second.headers.get('x-pbz-cache'), 'HIT');
  assert.equal(calls, 2);

  // 冷却窗口内（< 15s）即使带 force=1 也命中缓存不打上游
  const throttled = await handleSteamAchievementsRequest(
    new Request(`https://pbz.arieszhou.com/api/steam/achievements?id=${validId}&force=1`),
    { STEAM_API_KEY: 'secret-value-xyz' },
    null,
    { fetchImpl: mockFetch, cache, now: () => t0 + FORCE_COOLDOWN_MS - 1000 }
  );
  assert.equal(throttled.status, 200);
  assert.equal(throttled.headers.get('x-pbz-cache'), 'HIT');
  assert.equal(calls, 2);

  // 超过 15s 冷却后 force=1 绕过缓存重新回源
  const third = await handleSteamAchievementsRequest(
    new Request(`https://pbz.arieszhou.com/api/steam/achievements?id=${validId}&force=1`),
    { STEAM_API_KEY: 'secret-value-xyz' },
    null,
    { fetchImpl: mockFetch, cache, now: () => t0 + FORCE_COOLDOWN_MS + 5000 }
  );
  assert.equal(third.status, 200);
  assert.equal(third.headers.get('x-pbz-cache'), 'BYPASS');
  assert.equal(calls, 4);
});

test('Worker 解析并缓存 Vanity URL，正确归类 403 无效密钥、隐私未公开、未拥有游戏与超时错误', async () => {
  const validId = (STEAM_ID64_BASE + 555n).toString();
  const t0 = 1765944000000;

  // 1. Vanity 解析缓存 + 隐私未公开负缓存（同一缓存命中不重复打上游）
  const cache1 = createMockCache();
  let vanityCalls = 0;
  let achCalls = 0;
  const privateFetch = async url => {
    if (url.includes('ResolveVanityURL')) {
      vanityCalls++;
      return makeJsonResponse({ response: { success: 1, steamid: validId } });
    }
    if (url.includes('GetPlayerAchievements')) {
      achCalls++;
      return makeJsonResponse({ playerstats: { error: 'Profile is not public', success: false } }, 403);
    }
    return makeJsonResponse({
      response: { players: [{ steamid: validId, personaname: 'Hidden', communityvisibilitystate: 1 }] },
    });
  };

  const privateRes = await handleSteamAchievementsRequest(
    new Request('https://pbz-companion.example.workers.dev/api/steam/achievements?id=Soul_Vanity'),
    { STEAM_API_KEY: 'top-secret-token' },
    null,
    { cache: cache1, fetchImpl: privateFetch, now: () => t0 }
  );
  assert.equal(privateRes.status, 403);
  assert.equal(privateRes.headers.get('x-robots-tag'), 'noindex');
  const privateBody = await privateRes.json();
  assert.equal(privateBody.error, 'profile_private');
  assert.match(privateBody.message, /游戏详情/);
  assert.equal(vanityCalls, 1);
  assert.equal(achCalls, 1);

  // 再次请求大小写不同的同一 Vanity：命中 Vanity 缓存 + 错误负缓存
  const privateRes2 = await handleSteamAchievementsRequest(
    new Request('https://pbz-companion.example.workers.dev/api/steam/achievements?id=soul_vanity'),
    { STEAM_API_KEY: 'top-secret-token' },
    null,
    { cache: cache1, fetchImpl: privateFetch, now: () => t0 + 5000 }
  );
  assert.equal(privateRes2.status, 403);
  assert.equal(privateRes2.headers.get('x-pbz-cache'), 'HIT');
  assert.equal(vanityCalls, 1);
  assert.equal(achCalls, 1);

  // 错误负缓存的 force=1 在 3 秒内仍受短冷却保护，超过 3 秒后立即回源（无需等满 15 秒）
  const privateForceTooSoon = await handleSteamAchievementsRequest(
    new Request('https://pbz-companion.example.workers.dev/api/steam/achievements?id=soul_vanity&force=1'),
    { STEAM_API_KEY: 'top-secret-token' },
    null,
    { cache: cache1, fetchImpl: privateFetch, now: () => t0 + ERROR_FORCE_COOLDOWN_MS - 500 }
  );
  assert.equal(privateForceTooSoon.status, 403);
  assert.equal(privateForceTooSoon.headers.get('x-pbz-cache'), 'HIT');
  assert.equal(achCalls, 1);

  let nowPublic = false;
  const privateToPublicFetch = async url => {
    if (url.includes('GetPlayerAchievements')) {
      achCalls++;
      if (!nowPublic) {
        return makeJsonResponse({ playerstats: { error: 'Profile is not public', success: false } }, 403);
      }
      return makeJsonResponse({
        playerstats: { steamID: validId, success: true, achievements: [{ apiname: 'ACH_001', achieved: 1, unlocktime: 100 }] },
      });
    }
    return makeJsonResponse({
      response: { players: [{ steamid: validId, personaname: 'NowPublic', communityvisibilitystate: 3 }] },
    });
  };
  nowPublic = true;
  const retrySuccess = await handleSteamAchievementsRequest(
    new Request('https://pbz-companion.example.workers.dev/api/steam/achievements?id=soul_vanity&force=1'),
    { STEAM_API_KEY: 'top-secret-token' },
    null,
    { cache: cache1, fetchImpl: privateToPublicFetch, now: () => t0 + ERROR_FORCE_COOLDOWN_MS + 100 }
  );
  assert.equal(retrySuccess.status, 200);
  assert.equal(retrySuccess.headers.get('x-pbz-cache'), 'BYPASS');
  assert.equal((await retrySuccess.json()).personaName, 'NowPublic');
  assert.equal(achCalls, 2);

  // 2. 无效/吊销的 STEAM_API_KEY 返回 403 HTML，必须归类为 502 upstream_auth_error 而非 profile_private
  const cacheKeyErr = createMockCache();
  const invalidKeyRes = await handleSteamAchievementsRequest(
    new Request(`https://pbz.arieszhou.com/api/steam/achievements?id=${validId}`),
    { STEAM_API_KEY: 'revoked-key' },
    null,
    {
      cache: cacheKeyErr,
      fetchImpl: async () => new Response('<html><h1>Forbidden</h1></html>', {
        status: 403,
        headers: { 'Content-Type': 'text/html' },
      }),
    }
  );
  assert.equal(invalidKeyRes.status, 502);
  assert.equal((await invalidKeyRes.json()).error, 'upstream_auth_error');
  assert.equal(cacheKeyErr.store.size, 0);

  // 3. 账号不存在
  const notFoundRes = await handleSteamAchievementsRequest(
    new Request(`https://pbz.arieszhou.com/api/steam/achievements?id=${validId}`),
    { STEAM_API_KEY: 'top-secret-token' },
    null,
    {
      cache: createMockCache(),
      fetchImpl: async url => {
        if (url.includes('GetPlayerAchievements')) {
          return makeJsonResponse({ playerstats: { error: 'Requested app has no stats', success: false } }, 400);
        }
        return makeJsonResponse({ response: { players: [] } });
      },
    }
  );
  assert.equal(notFoundRes.status, 404);
  assert.equal((await notFoundRes.json()).error, 'profile_not_found');

  // 4. 账号存在但未查到游戏成就记录
  const noGameRes = await handleSteamAchievementsRequest(
    new Request(`https://pbz.arieszhou.com/api/steam/achievements?id=${validId}`),
    { STEAM_API_KEY: 'top-secret-token' },
    null,
    {
      cache: createMockCache(),
      fetchImpl: async url => {
        if (url.includes('GetPlayerAchievements')) {
          return makeJsonResponse({ playerstats: { error: 'Requested app has no stats', success: false } }, 400);
        }
        return makeJsonResponse({
          response: { players: [{ steamid: validId, personaname: 'PublicUser', communityvisibilitystate: 3 }] },
        });
      },
    }
  );
  assert.equal(noGameRes.status, 404);
  assert.equal((await noGameRes.json()).error, 'game_not_found');

  // 5. GetPlayerSummaries 瞬时失败时仅写入极短降级缓存（15s），避免空昵称长时间缓存同时防止上游放大
  const cacheSummaryFail = createMockCache();
  const firstFailSummary = await handleSteamAchievementsRequest(
    new Request(`https://pbz.arieszhou.com/api/steam/achievements?id=${validId}`),
    { STEAM_API_KEY: 'top-secret-token' },
    null,
    {
      cache: cacheSummaryFail,
      now: () => t0,
      fetchImpl: async url => {
        if (url.includes('GetPlayerAchievements')) {
          return makeJsonResponse({
            playerstats: { steamID: validId, success: true, achievements: [{ apiname: 'ACH_001', achieved: 1, unlocktime: 100 }] },
          });
        }
        return new Response('503', { status: 503 });
      },
    }
  );
  assert.equal(firstFailSummary.status, 200);
  assert.equal((await firstFailSummary.json()).personaName, '');
  assert.equal(cacheSummaryFail.store.size, 1);
  const cachedDegraded = [...cacheSummaryFail.store.values()][0];
  assert.match(cachedDegraded.headers.get('Cache-Control') || '', /max-age=15\b/);

  // 6. 上游超时且响应中绝不泄露密钥
  const timeoutRes = await handleSteamAchievementsRequest(
    new Request(`https://pbz.arieszhou.com/api/steam/achievements?id=${validId}`),
    { STEAM_API_KEY: 'top-secret-token' },
    null,
    {
      cache: createMockCache(),
      fetchImpl: async () => {
        const err = new Error('aborted top-secret-token');
        err.name = 'AbortError';
        throw err;
      },
    }
  );
  assert.equal(timeoutRes.status, 504);
  const timeoutText = await timeoutRes.text();
  assert.ok(!timeoutText.includes('top-secret-token'));
  assert.equal(JSON.parse(timeoutText).error, 'upstream_timeout');
});

test('Worker 默认入口仅保留 default 导出，且正确路由 /api/* 与 ASSETS 回退', async () => {
  // Cloudflare workerd 要求入口模块不能具名导出原始值常量或非 Handler 成员
  assert.deepEqual(Object.keys(workerEntry), ['default']);
  assert.equal(typeof workerDefault.fetch, 'function');

  const notFound = await workerDefault.fetch(
    new Request('https://pbz.arieszhou.com/api/unknown'),
    {},
    null
  );
  assert.equal(notFound.status, 404);
  assert.equal((await notFound.json()).error, 'not_found');

  let assetHit = false;
  const staticRes = await workerDefault.fetch(
    new Request('https://pbz.arieszhou.com/index.html'),
    {
      ASSETS: {
        async fetch() {
          assetHit = true;
          return new Response('<html>ok</html>', { status: 200 });
        },
      },
    },
    null
  );
  assert.equal(assetHit, true);
  assert.equal(staticRes.status, 200);
});

function loadSteamSandbox({ protocol = 'https:', online = true, initialStorage = {}, fetchImpl, startTime = 1765944000000 } = {}) {
  const storageMap = new Map(Object.entries(initialStorage));
  const listeners = new Map();
  let fakeNow = startTime;
  class FakeDate extends Date {
    constructor(...args) {
      if (args.length === 0) super(fakeNow);
      else super(...args);
    }
    static now() {
      return fakeNow;
    }
  }
  const localStorage = {
    getItem: k => (storageMap.has(k) ? storageMap.get(k) : null),
    setItem: (k, v) => { storageMap.set(k, String(v)); },
    removeItem: k => { storageMap.delete(k); },
  };
  const win = {
    addEventListener: (type, fn) => {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatch: (type, event) => {
      for (const fn of listeners.get(type) || []) fn(event);
    },
  };
  const context = vm.createContext({
    window: win,
    localStorage,
    location: { protocol },
    navigator: { onLine: online },
    URLSearchParams,
    Date: FakeDate,
    fetch: fetchImpl || (async () => makeJsonResponse({ error: 'unexpected' }, 500)),
  });
  const code = fs.readFileSync(path.join(ROOT, 'js/steam.js'), 'utf8');
  vm.runInContext(code, context);
  return {
    PBZSteam: win.PBZSteam,
    storageMap,
    localStorage,
    win,
    advance: ms => { fakeNow += ms; },
    getNow: () => fakeNow,
  };
}

test('js/steam.js 绑定、分槽位生命周期、退避、防跨标签过期覆盖与离线/静态预览降级', async () => {
  const validId = (STEAM_ID64_BASE + 42n).toString();
  const calls = [];
  let mode = 'ok';
  let deferredResolve = null;

  const { PBZSteam, storageMap, localStorage, win, advance, getNow } = loadSteamSandbox({
    fetchImpl: async url => {
      calls.push(url);
      if (mode === 'static404') {
        return new Response('<html>404 Not Found</html>', {
          status: 404,
          headers: { 'Content-Type': 'text/html' },
        });
      }
      if (mode === 'emptyName') {
        return makeJsonResponse({
          steamId: validId,
          personaName: '',
          fetchedAt: 1000, // 故意给偏移服务端时间，验证客户端使用本地时钟
          unlocked: { ACH_001: 1765900000 },
        });
      }
      if (mode === 'deferred') {
        return new Promise(resolve => { deferredResolve = resolve; });
      }
      return makeJsonResponse({
        steamId: validId,
        personaName: '无名剑客',
        fetchedAt: 1000, // 客户端应使用本地 Date.now() 而非服务端时钟
        unlocked: { ACH_001: 1765900000, ACH_066: 1765905000 },
      });
    },
  });

  // 初始未绑定
  assert.equal(PBZSteam.getState().bound, false);
  assert.equal(PBZSteam.isAppliedToSlot('slot-1'), false);

  // 首次绑定不带 force=1，并使用本地时间记录 lastSyncedAt
  const bindRes = await PBZSteam.bind('42');
  assert.equal(bindRes.ok, true);
  assert.ok(!calls.at(-1).includes('force=1'));
  assert.equal(PBZSteam.getState().steamId, validId);
  assert.equal(PBZSteam.getState().personaName, '无名剑客');
  assert.equal(PBZSteam.getState().lastSyncedAt, getNow());
  assert.equal(PBZSteam.getUnlockTime('ACH_001'), 1765900000);
  assert.equal(PBZSteam.getUnlockTime('ACH_002'), null);
  assert.equal(PBZSteam.isAppliedToSlot('slot-1'), true);

  // 刚绑定后 5 分钟内不触发自动刷新
  assert.equal(await PBZSteam.maybeAutoSync(), null);

  // 仅对 slot-2 忽略 Steam 状态，并验证 copySlot / clearSlot
  PBZSteam.setAppliedToSlot('slot-2', false);
  assert.equal(PBZSteam.isAppliedToSlot('slot-2'), false);
  assert.equal(PBZSteam.isAppliedToSlot('slot-1'), true);
  PBZSteam.copySlot('slot-2', 'slot-3');
  assert.equal(PBZSteam.isAppliedToSlot('slot-3'), false);
  PBZSteam.clearSlot('slot-2');
  assert.equal(PBZSteam.isAppliedToSlot('slot-2'), true);

  // 推进 6 分钟，触发静默自动同步（不带 force=1），且上游空昵称不清空已存昵称
  advance(6 * 60 * 1000);
  mode = 'emptyName';
  const autoRes = await PBZSteam.maybeAutoSync();
  assert.equal(autoRes.ok, true);
  assert.ok(!calls.at(-1).includes('force=1'));
  assert.equal(PBZSteam.getState().personaName, '无名剑客');

  // 手动同步带 force=1，且 15 秒内再次点击触发冷却
  mode = 'ok';
  const manual1 = await PBZSteam.syncNow();
  assert.equal(manual1.ok, true);
  assert.ok(calls.at(-1).includes('force=1'));

  const manual2 = await PBZSteam.syncNow();
  assert.equal(manual2.ok, false);
  assert.equal(manual2.error, 'cooldown');

  // 推进 6 分钟后，静态预览 404 HTML 降级：保留既有缓存且进入 2 分钟自动重试退避
  advance(6 * 60 * 1000);
  mode = 'static404';
  const callsBeforeFail = calls.length;
  const failAuto = await PBZSteam.maybeAutoSync();
  assert.equal(failAuto.ok, false);
  assert.match(failAuto.message, /纯静态预览/);
  assert.equal(PBZSteam.getUnlockTime('ACH_001'), 1765900000);
  // 退避窗口内再次 maybeAutoSync 不重复发请求
  assert.equal(await PBZSteam.maybeAutoSync(), null);
  assert.equal(calls.length, callsBeforeFail + 1);

  // 推进 3 分钟超过退避后，模拟同步途中跨标签解绑：旧在途响应必须被取消且 syncing 立即复位
  advance(3 * 60 * 1000);
  mode = 'deferred';
  const inflightCrossTab = PBZSteam.maybeAutoSync();
  assert.equal(PBZSteam.getState().syncing, true);
  storageMap.delete(PBZSteam.STORAGE_KEY);
  win.dispatch('storage', { key: PBZSteam.STORAGE_KEY, storageArea: localStorage });
  assert.equal(PBZSteam.getState().bound, false);
  assert.equal(PBZSteam.getState().syncing, false);
  deferredResolve(makeJsonResponse({
    steamId: validId,
    personaName: '跨标签幽灵回写',
    fetchedAt: getNow(),
    unlocked: { ACH_001: 1765900000 },
  }));
  const lateCrossTab = await inflightCrossTab;
  assert.equal(lateCrossTab.error, 'cancelled');
  assert.equal(PBZSteam.getState().bound, false);

  // 跨标签 storage 事件写入新账号同步
  let notified = 0;
  PBZSteam.subscribe(() => { notified++; });
  storageMap.set(PBZSteam.STORAGE_KEY, JSON.stringify({
    version: 1,
    steamId: validId,
    personaName: '跨标签同步',
    lastSyncedAt: getNow(),
    unlocked: { ACH_010: 1765910000 },
    ignoredSlots: [],
  }));
  win.dispatch('storage', { key: PBZSteam.STORAGE_KEY, storageArea: localStorage });
  assert.equal(notified, 1);
  assert.equal(PBZSteam.getState().personaName, '跨标签同步');
  assert.equal(PBZSteam.getUnlockTime('ACH_010'), 1765910000);

  // await res.json() 期间解除绑定：迟到的 JSON 解析结果同样必须取消，不能复活账号
  let resolveJsonBody = null;
  let markJsonStarted = null;
  const jsonStarted = new Promise(resolve => { markJsonStarted = resolve; });
  const { PBZSteam: steam2 } = loadSteamSandbox({
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      headers: new Headers({ 'Content-Type': 'application/json; charset=utf-8' }),
      json: () => {
        markJsonStarted();
        return new Promise(resolve => { resolveJsonBody = resolve; });
      },
    }),
  });
  const pendingBind = steam2.bind('42');
  await jsonStarted;
  steam2.unlink();
  assert.equal(steam2.getState().bound, false);
  resolveJsonBody({
    steamId: validId,
    personaName: 'JSON期间幽灵回写',
    fetchedAt: Date.now(),
    unlocked: { ACH_001: 1765900000 },
  });
  const lateJson = await pendingBind;
  assert.equal(lateJson.error, 'cancelled');
  assert.equal(steam2.getState().bound, false);
});

test('js/steam.js 暴露 errorCode、支持强制重试绑定，且后台静默遇非公开仅写温和提示', async () => {
  const validId = (STEAM_ID64_BASE + 99n).toString();
  const calls = [];
  let mode = 'private';

  const { PBZSteam, advance } = loadSteamSandbox({
    fetchImpl: async url => {
      calls.push(url);
      if (mode === 'private') {
        return makeJsonResponse({ error: 'profile_private', message: '未公开' }, 403);
      }
      return makeJsonResponse({
        steamId: validId,
        personaName: '破局剑客',
        fetchedAt: Date.now(),
        unlocked: { ACH_001: 1765900000 },
      });
    },
  });

  // 1. 首次绑定遇到 profile_private 时记录 errorCode
  const failBind = await PBZSteam.bind('99');
  assert.equal(failBind.ok, false);
  assert.equal(failBind.error, 'profile_private');
  assert.equal(PBZSteam.getState().errorCode, 'profile_private');
  assert.ok(!calls.at(-1).includes('force=1'));

  // 2. 点击「我已设为公开，立即重试」传入 { force: true } 后带 force=1 且成功后清空 errorCode
  mode = 'ok';
  const retryBind = await PBZSteam.bind('99', { force: true });
  assert.equal(retryBind.ok, true);
  assert.ok(calls.at(-1).includes('force=1'));
  assert.equal(PBZSteam.getState().errorCode, '');
  assert.equal(PBZSteam.getState().error, '');

  // 3. 玩家改回私密后触发后台静默自动刷新：仅温和提示并保留缓存，不设置 error/errorCode
  advance(6 * 60 * 1000);
  mode = 'private';
  const silentRes = await PBZSteam.maybeAutoSync();
  assert.equal(silentRes.ok, false);
  assert.equal(silentRes.error, 'profile_private');
  assert.equal(PBZSteam.getState().error, '');
  assert.equal(PBZSteam.getState().errorCode, '');
  assert.match(PBZSteam.getState().notice, /已保留上次同步缓存/);
  assert.equal(PBZSteam.getUnlockTime('ACH_001'), 1765900000);
});

test('js/steam.js 在 file:// 与损坏 localStorage 下安全降级', async () => {
  const { PBZSteam } = loadSteamSandbox({
    protocol: 'file:',
    initialStorage: { pbz_steam_link_v1: '{broken-json' },
  });
  assert.equal(PBZSteam.getState().bound, false);
  assert.equal(PBZSteam.getState().remoteAvailable, false);
  const res = await PBZSteam.bind('76561198000000000');
  assert.equal(res.ok, false);
  assert.equal(res.error, 'unavailable');
});

test('build.py 生成的 dist/sw.js 跳过 /api/ 路径不拦截动态接口', () => {
  const swPath = path.join(ROOT, 'dist', 'sw.js');
  if (!fs.existsSync(swPath)) {
    assert.fail('缺少 dist/sw.js，请先运行 python3 -I tools/build.py');
  }
  const sw = fs.readFileSync(swPath, 'utf8');
  assert.match(sw, /url\.pathname\.startsWith\(['"]\/api\/['"]\)/);
  assert.match(sw, /\.\/js\/steam\.js\?v=[0-9a-f]{8}/);
});

function loadRealDataset() {
  const achievements = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/achievements.json'), 'utf8'));
  const questData = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/quests.json'), 'utf8'));
  const collectibles = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/collectibles.json'), 'utf8'));
  const routes = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/routes.json'), 'utf8'));
  return {
    achievements,
    quests: questData.quests,
    links: questData.links,
    mainChapters: questData.mainChapters,
    prereqRules: questData.prereqRules,
    collectibles,
    routes,
  };
}

function loadProgressAndSteamSandbox({ initialStorage = {}, fetchImpl } = {}) {
  const storageMap = new Map(Object.entries(initialStorage));
  const listeners = new Map();
  const localStorage = {
    getItem: k => (storageMap.has(k) ? storageMap.get(k) : null),
    setItem: (k, v) => { storageMap.set(k, String(v)); },
    removeItem: k => { storageMap.delete(k); },
    get length() { return storageMap.size; },
    key: i => [...storageMap.keys()][i] ?? null,
  };
  const win = {
    localStorage,
    addEventListener: (type, fn) => {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatch: (type, event) => {
      for (const fn of listeners.get(type) || []) fn(event);
    },
  };
  const context = vm.createContext({
    window: win,
    localStorage,
    location: { protocol: 'https:' },
    navigator: { onLine: true },
    URLSearchParams,
    Date,
    console,
    btoa,
    atob,
    Uint8Array,
    TextEncoder,
    TextDecoder,
    fetch: fetchImpl || (async () => makeJsonResponse({ error: 'unexpected' }, 500)),
  });
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/progress.js'), 'utf8'), context);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'js/steam.js'), 'utf8'), context);
  return {
    PBZProgress: win.PBZProgress,
    PBZSteam: win.PBZSteam,
    storageMap,
    localStorage,
    win,
  };
}

test('deriveProgressFromAchievements 严格倒推主线闭包、单步流程、收集与速通，并保留未匹配成就', () => {
  const { PBZSteam } = loadSteamSandbox();
  const dataset = loadRealDataset();

  // 1. 仅解锁无法严格映射的战斗/探索成就（ACH_001 / ACH_048 / ACH_055）不推算任何地图项
  const unmatched = PBZSteam.deriveProgressFromAchievements(
    { ACH_001: 1765900001, ACH_048: 1765900002, ACH_055: 1765900003 },
    dataset
  );
  assert.equal(unmatched.quest.size, 0);
  assert.equal(unmatched.qstep.size, 0);
  assert.equal(unmatched.collect.size, 0);
  assert.equal(unmatched.speedrun.size, 0);

  // 2. ACH_058 倒推 young-mistress + 主线闭包 m1..m3 + 单步 m4:0 + young-mistress 收集组 + 对应速通步骤
  const d58 = PBZSteam.deriveProgressFromAchievements({ ACH_058: 1765901000 }, dataset);
  for (const qid of ['m1', 'm2', 'm3', 'young-mistress']) {
    assert.ok(d58.quest.has(qid), `应推导出任务 ${qid}`);
  }
  assert.ok(!d58.quest.has('m4'), '不应越界推导尚未完成的 m4');
  assert.ok(!d58.quest.has('boat'), '到达 m3 时不应推导 boat');
  assert.ok(!d58.quest.has('cry'), '未匹配支线 cry 应保持原状');
  assert.ok(d58.qstep.has('m4:0'), '应精确推导单步 m4:0');
  assert.ok(!d58.qstep.has('m4:1'), '不应误推导 m4:1');
  assert.ok(d58.qstep.has('m1:0'), '已完成任务应自动补全其全部流程步骤');
  assert.equal(d58.collect.size, 5, 'young-mistress 分组应包含 5 项收集品');
  assert.ok(d58.collect.has('c-young-mistress-912604'));
  const m1SpeedrunIds = dataset.routes.flatMap(r => r.steps).filter(s => s.questId === 'm1').map(s => s.id);
  assert.ok(m1SpeedrunIds.length > 0);
  for (const sid of m1SpeedrunIds) assert.ok(d58.speedrun.has(sid), `应同步推导速通节点 ${sid}`);

  // 3. ACH_007 (m7) 触发主线闭包 m1..m7 并自动补齐跨区主线前置 boat
  const d07 = PBZSteam.deriveProgressFromAchievements({ ACH_007: 1765902000 }, dataset);
  for (const qid of ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7', 'boat']) {
    assert.ok(d07.quest.has(qid), `ACH_007 应推导出 ${qid}`);
  }
  assert.ok(!d07.quest.has('m8'), 'ACH_007 不应推导 m8');
  assert.equal(d07.collect.size, 0, 'ACH_007 不含收集组映射');
});

test('PBZProgress 双层叠加、手动取消抑制、槽位复制、仅看本档、解绑恢复与清空本档', async () => {
  const validId = (STEAM_ID64_BASE + 777n).toString();
  const dataset = loadRealDataset();
  const { PBZProgress, PBZSteam, storageMap } = loadProgressAndSteamSandbox({
    fetchImpl: async () => makeJsonResponse({
      steamId: validId,
      personaName: '推导测试员',
      fetchedAt: Date.now(),
      unlocked: { ACH_001: 1765900001, ACH_058: 1765900002 },
    }),
  });

  const questIds = dataset.quests.map(r => r[0]);
  const stepIds = dataset.quests.flatMap(r => String(r[4]).split('|').map(s => s.trim()).filter(Boolean).map((_, i) => `${r[0]}:${i}`));
  const collectIds = dataset.collectibles.map(c => c.id);
  const speedrunIds = dataset.routes.flatMap(r => r.steps.map(s => s.id));

  const questStore = PBZProgress.createStore('quest', null, questIds);
  const stepStore = PBZProgress.createStore('qstep', null, stepIds);
  const collectStore = PBZProgress.createStore('collect', null, collectIds);
  const speedrunStore = PBZProgress.createStore('speedrun', null, speedrunIds);

  PBZSteam.configureDerivation(dataset);
  PBZProgress.setExternalOverlay((slotId, mode) => PBZSteam.getDerivedForSlot(slotId)?.[mode] || null);
  PBZSteam.subscribe(() => { PBZProgress.refreshExternal(); });

  // 1. 绑定前手动勾选未匹配任务 cry
  questStore.toggle('cry');
  assert.equal(questStore.done.has('cry'), true);
  assert.equal(questStore.isManual('cry'), true);
  assert.equal(questStore.isDerived('cry'), false);

  // 2. 绑定 Steam 后，叠加推导项且不污染手动存储，未匹配项 cry 保持原状
  const bindRes = await PBZSteam.bind('777');
  assert.equal(bindRes.ok, true);
  assert.equal(questStore.done.has('cry'), true);
  assert.equal(questStore.isManual('cry'), true);
  assert.equal(questStore.done.has('m1'), true);
  assert.equal(questStore.isDerived('m1'), true);
  assert.equal(questStore.isManual('m1'), false);
  assert.equal(stepStore.done.has('m4:0'), true);
  assert.equal(stepStore.isDerived('m4:0'), true);
  assert.equal(collectStore.done.has('c-young-mistress-912604'), true);
  assert.equal(collectStore.isDerived('c-young-mistress-912604'), true);
  assert.ok(speedrunStore.done.size > 0);
  // 确认推导项 m1 未写入手动 localStorage 键
  assert.equal(storageMap.has('pbz_progress_v2:quest:m1'), false);

  // 3. 手动取消推导项 m1：写入按槽位抑制键，刷新叠加后不反弹
  questStore.toggle('m1');
  assert.equal(questStore.done.has('m1'), false);
  assert.equal(questStore.isDerived('m1'), false);
  assert.equal(storageMap.get('pbz_progress_v2:sup:quest:m1'), '1');
  PBZProgress.refreshExternal();
  assert.equal(questStore.done.has('m1'), false, '再次刷新外部叠加后已取消项不得反弹');

  // 4. 复制当前槽位到 slot-2：继承手动项 cry 和抑制项 m1，但不把推导项 m2 固化为 manual
  const cloneRes = PBZProgress.createSlot({ name: '二周目', copyFrom: 'slot-1' });
  assert.equal(cloneRes.ok, true);
  const slot2 = cloneRes.slot.id;
  assert.equal(questStore.done.has('cry'), true);
  assert.equal(questStore.done.has('m1'), false, '抑制状态应随槽位复制');
  assert.equal(questStore.done.has('m2'), true);
  assert.equal(questStore.isDerived('m2'), true);
  assert.equal(questStore.isManual('m2'), false, '复制槽位不应将推导项固化为手动记录');

  // 5. 对 slot-2 启用「仅看本档进度」：仅保留手动项 cry，slot-1 不受影响
  PBZSteam.setAppliedToSlot(slot2, false);
  assert.equal(questStore.done.has('cry'), true);
  assert.equal(questStore.done.has('m2'), false);
  assert.equal(collectStore.done.size, 0);

  // 切回 slot-1，slot-1 推导仍在且 m1 仍被抑制
  PBZProgress.switchSlot('slot-1');
  assert.equal(questStore.done.has('m2'), true);
  assert.equal(questStore.done.has('m1'), false);

  // 重新勾选 m1 后成为手动项并清除抑制键
  questStore.toggle('m1');
  assert.equal(questStore.done.has('m1'), true);
  assert.equal(questStore.isManual('m1'), true);
  assert.equal(questStore.isDerived('m1'), false);
  assert.equal(storageMap.has('pbz_progress_v2:sup:quest:m1'), false);

  // 6. 清空本档进度：彻底归零且自动关闭本档 Steam 叠加，刷新不反弹
  PBZProgress.resetAll();
  assert.equal(PBZSteam.isAppliedToSlot('slot-1'), false);
  assert.equal(questStore.done.size, 0);
  assert.equal(stepStore.done.size, 0);
  assert.equal(collectStore.done.size, 0);
  assert.equal(speedrunStore.done.size, 0);
  PBZProgress.refreshExternal();
  assert.equal(questStore.done.size, 0);

  // 7. 恢复 slot-1 的 Steam 叠加后解除绑定：推导项全部撤回，手动项完整保留
  PBZSteam.setAppliedToSlot('slot-1', true);
  assert.equal(questStore.done.has('m2'), true);
  questStore.toggle('cry');
  PBZSteam.unlink();
  assert.equal(questStore.done.has('m2'), false);
  assert.equal(questStore.done.has('cry'), true);
  assert.equal(collectStore.done.size, 0);
});

test('PBZProgress.createPrereqResolver 严格无环、排除半程边，并正确规划任务/步骤/速通必经前置', () => {
  const { PBZProgress } = loadProgressAndSteamSandbox();
  const questData = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/quests.json'), 'utf8'));
  const routes = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/routes.json'), 'utf8'));
  const geoCtx = vm.createContext({});
  const geo = vm.runInContext(`${fs.readFileSync(path.join(ROOT, 'geography.js'), 'utf8')}\n;GEO;`, geoCtx);
  const marks = geo[1];

  const resolver = PBZProgress.createPrereqResolver({
    quests: questData.quests,
    links: questData.links,
    mainChapters: questData.mainChapters,
    prereqRules: questData.prereqRules,
    marks,
    routes,
  });

  // 1. 全图 62 个任务严格无环（不存在互相依赖 A∈prereqs(B) 且 B∈prereqs(A)）
  const qids = questData.quests.map(r => r[0]);
  for (const a of qids) {
    const pa = new Set(resolver.questPrereqs(a));
    assert.equal(pa.has(a), false, `${a} 不得依赖自身`);
    for (const b of pa) {
      assert.equal(resolver.questPrereqs(b).includes(a), false, `发现循环依赖: ${a} <-> ${b}`);
    }
  }

  // 2. 边界精度：无前置与跨区次要锚点不误补
  assert.deepEqual([...resolver.questPrereqs('purge-sect')], []);
  assert.deepEqual([...resolver.questPrereqs('flower')], []);
  assert.deepEqual([...resolver.questPrereqs('m1')], []);
  assert.deepEqual([...resolver.questPrereqs('m3')], ['m1', 'm2']);

  // 3. 半程边排除：blood/chaos/fist-heart/use-against-them 仅需入庄触发落雪，不倒推 m8 已完成；mindseal/cui 仍严格依赖 m8
  const bloodPrereqs = [...resolver.questPrereqs('blood')];
  assert.equal(bloodPrereqs.includes('m7'), true);
  assert.equal(bloodPrereqs.includes('red'), true);
  assert.equal(bloodPrereqs.includes('m1'), true);
  assert.equal(bloodPrereqs.includes('lake'), false, 'blood 不得误补真结局仪式 lake');
  assert.equal(bloodPrereqs.includes('m8'), false, 'blood 不得误补 m8');

  for (const snowId of ['chaos', 'fist-heart', 'use-against-them']) {
    const p = [...resolver.questPrereqs(snowId)];
    assert.equal(p.includes('m7'), true, `${snowId} 应包含前置 m7`);
    assert.equal(p.includes('m8'), false, `${snowId} 仅需进山庄落雪，不得误补 m8`);
  }
  assert.equal(resolver.questPrereqs('mindseal').includes('m8'), true, 'mindseal 仍需严格前置 m8');
  assert.equal(resolver.questPrereqs('cui').includes('m8'), true, 'cui 仍需严格前置 m8');

  const lakePrereqs = [...resolver.questPrereqs('lake')];
  assert.equal(lakePrereqs.includes('dream'), true);
  assert.equal(lakePrereqs.includes('kun'), true);
  assert.equal(lakePrereqs.includes('pipa'), true);
  assert.equal(lakePrereqs.includes('boat'), true);
  assert.equal(lakePrereqs.includes('red'), true);
  assert.equal(lakePrereqs.includes('blood'), false);

  // 4. 任务完成计划与防剧透守卫过滤（包括目标自身被守卫拦截）
  const m5Full = resolver.completeQuestPlan('m5');
  assert.deepEqual([...m5Full.questIds], ['m1', 'm2', 'm3', 'm4']);
  assert.equal(m5Full.qstepIds.includes('m5:0'), true);
  assert.equal(m5Full.qstepIds.includes('m1:0'), true);

  const m5Guarded = resolver.completeQuestPlan('m5', { canIncludeQuest: id => id !== 'm4' });
  assert.deepEqual([...m5Guarded.questIds], ['m1', 'm2', 'm3']);
  assert.equal(m5Guarded.qstepIds.some(s => s.startsWith('m4:')), false);

  const m5TargetBlocked = resolver.completeQuestPlan('m5', { canIncludeQuest: id => id !== 'm5' });
  assert.deepEqual([...m5TargetBlocked.questIds], []);
  assert.deepEqual([...m5TargetBlocked.qstepIds], []);

  // 5. 任务流程步骤：主线步骤补齐前序步骤与上一章主线，支线步骤仅补齐本任务前序步骤
  const m4Step1 = resolver.completeStepPlan('m4:1');
  assert.deepEqual([...m4Step1.questIds], ['m1', 'm2', 'm3']);
  assert.equal(m4Step1.qstepIds.includes('m4:0'), true);
  assert.equal(m4Step1.qstepIds.includes('m4:1'), false);

  const redStep1 = resolver.completeStepPlan('red:1');
  assert.deepEqual([...redStep1.questIds], []);
  assert.deepEqual([...redStep1.qstepIds], ['red:0']);

  // 6. 速通路线步骤：补齐前序必经步骤与区域/前置任务，不提前误补未达步骤任务，且受 canIncludeQuest 守卫约束
  const srPz4 = resolver.completeSpeedrunPlan('sr-pz-4');
  assert.equal(srPz4.speedrunIds.includes('sr-pz-1'), true);
  assert.equal(srPz4.speedrunIds.includes('sr-pz-2'), true);
  assert.equal(srPz4.speedrunIds.includes('sr-pz-3'), true);
  assert.equal(srPz4.questIds.includes('m6'), true);
  assert.equal(srPz4.questIds.includes('m7'), false);
  assert.equal(srPz4.questIds.includes('boat'), false, 'sr-pz-4 早于机关船步骤，不得提前误补 boat');

  const srPz4Blocked = resolver.completeSpeedrunPlan('sr-pz-4', { canIncludeQuest: id => id === 'm1' });
  assert.deepEqual([...srPz4Blocked.speedrunIds], []);
  assert.deepEqual([...srPz4Blocked.questIds], []);

  const srPzWhite = resolver.completeSpeedrunPlan('sr-pz-white');
  assert.equal(srPzWhite.questIds.includes('boat'), true);
  assert.equal(srPzWhite.questIds.includes('m6'), true);

  const srPz6 = resolver.completeSpeedrunPlan('sr-pz-6');
  assert.equal(srPz6.questIds.includes('m7'), true);
  assert.equal(srPz6.questIds.includes('m8'), false, 'sr-pz-6 仅需进入山庄（半程边 m8:blood），不得误补 m8 已完成');
  assert.equal(srPz6.questIds.includes('blood'), false);
  assert.equal(srPz6.questIds.includes('lake'), false);
});

test('Worker 拒绝跨源 Origin、执行每 IP 限流，且 resolveVanity 负缓存尊重 force=1 冷却', async () => {
  const validId = (STEAM_ID64_BASE + 555n).toString();
  const t0 = 1765944000000;

  // 1. 跨源与畸形 Origin 被 403 拒绝，同源放行
  for (const badOrigin of ['https://evil.example', 'not-a-valid-url']) {
    const res = await handleSteamAchievementsRequest(
      new Request(`https://pbz.arieszhou.com/api/steam/achievements?id=${validId}`, {
        headers: { Origin: badOrigin },
      }),
      { STEAM_API_KEY: 'top-secret-token' },
      null,
      { cache: createMockCache(), fetchImpl: async () => { throw new Error('should not fetch'); } }
    );
    assert.equal(res.status, 403);
    assert.equal((await res.json()).error, 'forbidden');
  }

  // 2. 同客户端 IP 超过窗口限额返回 429 + Retry-After，不同客户端 IP 互不影响
  const rateCache = createMockCache();
  const makeOkFetch = () => async url => {
    if (url.includes('GetPlayerAchievements')) {
      return makeJsonResponse({ playerstats: { steamID: validId, success: true, achievements: [] } });
    }
    return makeJsonResponse({ response: { players: [{ steamid: validId, personaname: 'LimitTester', communityvisibilitystate: 3 }] } });
  };
  const ipA = '198.51.100.11';
  const ipB = '198.51.100.12';
  for (let i = 0; i < 2; i++) {
    const okRes = await handleSteamAchievementsRequest(
      new Request(`https://pbz.arieszhou.com/api/steam/achievements?id=${validId}`, {
        headers: { 'CF-Connecting-IP': ipA, Origin: 'https://pbz.arieszhou.com' },
      }),
      { STEAM_API_KEY: 'top-secret-token' },
      null,
      { cache: rateCache, now: () => t0, rateLimitMax: 2, fetchImpl: makeOkFetch() }
    );
    assert.equal(okRes.status, 200);
  }
  const limitedRes = await handleSteamAchievementsRequest(
    new Request(`https://pbz.arieszhou.com/api/steam/achievements?id=${validId}`, {
      headers: { 'CF-Connecting-IP': ipA },
    }),
    { STEAM_API_KEY: 'top-secret-token' },
    null,
    { cache: rateCache, now: () => t0 + 1000, rateLimitMax: 2, fetchImpl: makeOkFetch() }
  );
  assert.equal(limitedRes.status, 429);
  assert.equal((await limitedRes.json()).error, 'rate_limited');
  assert.ok(Number(limitedRes.headers.get('Retry-After')) >= 1);

  const otherIpRes = await handleSteamAchievementsRequest(
    new Request(`https://pbz.arieszhou.com/api/steam/achievements?id=${validId}`, {
      headers: { 'CF-Connecting-IP': ipB },
    }),
    { STEAM_API_KEY: 'top-secret-token' },
    null,
    { cache: rateCache, now: () => t0 + 1000, rateLimitMax: 2, fetchImpl: makeOkFetch() }
  );
  assert.equal(otherIpRes.status, 200);

  // 3. resolveVanity 负缓存：冷却内直接命中缓存；超过 ERROR_FORCE_COOLDOWN_MS 且 force=1 时绕过负缓存重试
  const vanityCache = createMockCache();
  let vanityCalls = 0;
  let vanityFound = false;
  const vanityFetch = async url => {
    if (url.includes('ResolveVanityURL')) {
      vanityCalls++;
      return vanityFound
        ? makeJsonResponse({ response: { success: 1, steamid: validId } })
        : makeJsonResponse({ response: { success: 42, message: 'No match' } });
    }
    if (url.includes('GetPlayerAchievements')) {
      return makeJsonResponse({ playerstats: { steamID: validId, success: true, achievements: [] } });
    }
    return makeJsonResponse({ response: { players: [{ steamid: validId, personaname: 'Recovered', communityvisibilitystate: 3 }] } });
  };
  const firstMiss = await handleSteamAchievementsRequest(
    new Request('https://pbz.arieszhou.com/api/steam/achievements?id=freshvanity'),
    { STEAM_API_KEY: 'top-secret-token' },
    null,
    { cache: vanityCache, now: () => t0, rateLimit: false, fetchImpl: vanityFetch }
  );
  assert.equal(firstMiss.status, 404);
  assert.equal(vanityCalls, 1);

  // 冷却内 force=1 不穿透负缓存
  vanityFound = true;
  const tooSoon = await handleSteamAchievementsRequest(
    new Request('https://pbz.arieszhou.com/api/steam/achievements?id=freshvanity&force=1'),
    { STEAM_API_KEY: 'top-secret-token' },
    null,
    { cache: vanityCache, now: () => t0 + 1000, rateLimit: false, fetchImpl: vanityFetch }
  );
  assert.equal(tooSoon.status, 404);
  assert.equal(vanityCalls, 1);

  // 超过 ERROR_FORCE_COOLDOWN_MS 后 force=1 绕过负缓存并成功绑定
  const retried = await handleSteamAchievementsRequest(
    new Request('https://pbz.arieszhou.com/api/steam/achievements?id=freshvanity&force=1'),
    { STEAM_API_KEY: 'top-secret-token' },
    null,
    { cache: vanityCache, now: () => t0 + ERROR_FORCE_COOLDOWN_MS + 1000, rateLimit: false, fetchImpl: vanityFetch }
  );
  assert.equal(retried.status, 200);
  assert.equal(vanityCalls, 2);
});

test('空白新档默认隔离 Steam、分享导出仅含手动进度、解绑/换号清抑制墓碑、clearManual 与跨标签层切换', async () => {
  const idA = (STEAM_ID64_BASE + 801n).toString();
  const idB = (STEAM_ID64_BASE + 802n).toString();
  const dataset = loadRealDataset();
  const seenUrls = [];
  let activeSteamId = idA;
  const { PBZProgress, PBZSteam, storageMap, localStorage, win } = loadProgressAndSteamSandbox({
    fetchImpl: async url => {
      seenUrls.push(url);
      return makeJsonResponse({
        steamId: activeSteamId,
        personaName: activeSteamId === idA ? '账号甲' : '账号乙',
        fetchedAt: Date.now(),
        unlocked: { ACH_058: 1765900002 },
      });
    },
  });

  const questIds = dataset.quests.map(r => r[0]);
  const stepIds = dataset.quests.flatMap(r => String(r[4]).split('|').map(s => s.trim()).filter(Boolean).map((_, i) => `${r[0]}:${i}`));
  const collectIds = dataset.collectibles.map(c => c.id);
  const speedrunIds = dataset.routes.flatMap(r => r.steps.map(s => s.id));

  const questStore = PBZProgress.createStore('quest', null, questIds);
  PBZProgress.createStore('qstep', null, stepIds);
  PBZProgress.createStore('collect', null, collectIds);
  PBZProgress.createStore('speedrun', null, speedrunIds);

  PBZSteam.configureDerivation(dataset);
  PBZProgress.setExternalOverlay((slotId, mode) => PBZSteam.getDerivedForSlot(slotId)?.[mode] || null);
  const observedActiveDuringNotify = [];
  PBZSteam.subscribe(() => {
    observedActiveDuringNotify.push(PBZProgress.getActiveSlot().id);
    PBZProgress.refreshExternal();
  });

  // 1. 绑定 Steam（带 _t 防旧 SW 缓存参数）并手动勾选 cry
  questStore.toggle('cry');
  const bindA = await PBZSteam.bind('801');
  assert.equal(bindA.ok, true);
  assert.match(seenUrls.at(-1), /[?&]_t=\d+/);
  assert.equal(questStore.isManual('cry'), true);
  assert.equal(questStore.isDerived('m1'), true);

  // 2. 导出 JSON 快照与分享口令只包含手动进度（cry），绝不包含 Steam 推导项（m1..m3）
  const snap = PBZProgress.exportSnapshot();
  assert.deepEqual([...snap.modes.quest], ['cry']);
  assert.deepEqual([...snap.modes.collect], []);
  const enc = PBZProgress.encodeShareToken();
  assert.equal(typeof enc.token, 'string');
  assert.equal(enc.counts.quest, 1);
  assert.equal(enc.counts.collect, 0);
  const decoded = PBZProgress.decodeShareToken(enc.token);
  assert.equal(decoded.ok, true);
  assert.deepEqual([...decoded.modes.quest], ['cry']);
  assert.deepEqual([...decoded.modes.collect], []);

  // 3. 新建空白存档（不传 copyFrom）：默认隔离 Steam 叠加且不在事务中途用旧槽位触发 subscribe
  observedActiveDuringNotify.length = 0;
  const genBeforeCreate = PBZProgress.getGeneration();
  const blankRes = PBZProgress.createSlot({ name: '二周目空白' });
  assert.equal(blankRes.ok, true);
  assert.equal(observedActiveDuringNotify.length, 0, 'createSlot 内部不得在切换槽位前同步触发 PBZSteam.notify');
  assert.equal(PBZProgress.getGeneration() > genBeforeCreate, true);
  assert.equal(PBZSteam.isAppliedToSlot(blankRes.slot.id), false);
  assert.equal(questStore.done.size, 0);

  // 删除空白存档后清理 ignoredSlots，且不触发事务中途 notify
  observedActiveDuringNotify.length = 0;
  const delRes = PBZProgress.deleteSlot(blankRes.slot.id);
  assert.equal(delRes.ok, true);
  assert.equal(observedActiveDuringNotify.length, 0);
  assert.equal(PBZProgress.getActiveSlot().id, 'slot-1');

  // 4. clearManual 撤销手动标记时不写入 sup: 墓碑，底层 Steam 推算状态自然恢复
  questStore.set('m1', true);
  assert.equal(questStore.isManual('m1'), true);
  assert.equal(questStore.isDerived('m1'), false);
  questStore.clearManual('m1');
  assert.equal(questStore.isManual('m1'), false);
  assert.equal(questStore.isDerived('m1'), true);
  assert.equal(questStore.done.has('m1'), true);
  assert.equal(storageMap.has('pbz_progress_v2:sup:quest:m1'), false);

  // 5. 跨标签 sync() 能察觉 derived <-> manual 层变化（即便 done.has('m2') 始终为 true）
  assert.equal(questStore.isDerived('m2'), true);
  assert.equal(questStore.isManual('m2'), false);
  storageMap.set('pbz_progress_v2:quest:m2', '1');
  const changed = PBZProgress.sync({ key: 'pbz_progress_v2:quest:m2', storageArea: localStorage });
  assert.ok(changed.includes('quest'), '跨标签手动覆盖推算项时必须回报变更');
  assert.equal(questStore.isManual('m2'), true);
  assert.equal(questStore.isDerived('m2'), false);

  // 6. 手动取消 m1 产生 sup: 墓碑 -> 换绑账号乙自动清理全部槽位墓碑，m1 恢复为账号乙推导项
  questStore.toggle('m1');
  assert.equal(questStore.done.has('m1'), false);
  assert.equal(storageMap.get('pbz_progress_v2:sup:quest:m1'), '1');
  activeSteamId = idB;
  const bindB = await PBZSteam.bind('802');
  assert.equal(bindB.ok, true);
  assert.equal(storageMap.has('pbz_progress_v2:sup:quest:m1'), false);
  assert.equal(questStore.done.has('m1'), true);
  assert.equal(questStore.isDerived('m1'), true);

  // 7. 再次取消 m1 后解绑 -> 墓碑被清理，后续重新绑定同账号时不再被旧墓碑悄悄吞掉
  questStore.toggle('m1');
  assert.equal(storageMap.get('pbz_progress_v2:sup:quest:m1'), '1');
  PBZSteam.unlink();
  assert.equal(storageMap.has('pbz_progress_v2:sup:quest:m1'), false);
  const rebindB = await PBZSteam.bind('802');
  assert.equal(rebindB.ok, true);
  assert.equal(questStore.done.has('m1'), true);
  assert.equal(questStore.isDerived('m1'), true);
});

