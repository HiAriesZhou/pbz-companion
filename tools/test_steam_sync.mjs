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

  // 5. GetPlayerSummaries 瞬时失败时不写入空昵称缓存，且已有缓存时沿用旧昵称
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
  assert.equal(cacheSummaryFail.store.size, 0);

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
