/**
 * 红绿灯｜《影之刃零》江湖指南 — Cloudflare Worker 无状态 Steam 成就只读代理
 *
 * 仅拦截 /api/*，其余静态资源由 Wrangler Static Assets 直接分发。
 * 不持久化任何用户数据；STEAM_API_KEY 仅通过 Cloudflare Secrets / 本地 .dev.vars 注入。
 */

export const STEAM_APP_ID = '4115450';
export const STEAM_API_BASE = 'https://api.steampowered.com';
export const STEAM_ID64_BASE = 76561197960265728n;
export const STEAM_ID64_MAX = STEAM_ID64_BASE + 0xffffffffn;
export const EDGE_CACHE_TTL_SECONDS = 60;
export const DEGRADED_CACHE_TTL_SECONDS = 15;
export const FORCE_COOLDOWN_MS = 15 * 1000;
export const ERROR_FORCE_COOLDOWN_MS = 3 * 1000;
export const VANITY_CACHE_TTL_SECONDS = 600;
export const VANITY_NEGATIVE_TTL_SECONDS = 60;
export const ERROR_CACHE_TTL_SECONDS = 20;
export const UPSTREAM_TIMEOUT_MS = 8000;
export const RATE_LIMIT_WINDOW_MS = 60 * 1000;
export const RATE_LIMIT_MAX_REQUESTS = 30;
const MAX_RATE_LIMIT_ENTRIES = 1024;
const RATE_LIMIT_BUCKETS = new Map();

function getClientRateKey(request) {
  const cfIp = (request.headers.get('CF-Connecting-IP') || '').trim();
  if (cfIp) return cfIp.slice(0, 128);
  const xff = (request.headers.get('X-Forwarded-For') || '').split(',')[0].trim();
  if (xff) return xff.slice(0, 128);
  return 'anonymous';
}

function consumeRateLimit(key, nowMs, maxRequests) {
  const limit = Number.isInteger(maxRequests) && maxRequests > 0 ? maxRequests : RATE_LIMIT_MAX_REQUESTS;
  if (RATE_LIMIT_BUCKETS.size >= MAX_RATE_LIMIT_ENTRIES) {
    for (const [k, entry] of RATE_LIMIT_BUCKETS.entries()) {
      if (nowMs >= entry.resetAt) RATE_LIMIT_BUCKETS.delete(k);
    }
    if (RATE_LIMIT_BUCKETS.size >= MAX_RATE_LIMIT_ENTRIES) {
      const oldestKey = RATE_LIMIT_BUCKETS.keys().next().value;
      if (oldestKey !== undefined) RATE_LIMIT_BUCKETS.delete(oldestKey);
    }
  }
  const existing = RATE_LIMIT_BUCKETS.get(key);
  if (!existing || nowMs >= existing.resetAt || nowMs < existing.resetAt - RATE_LIMIT_WINDOW_MS) {
    RATE_LIMIT_BUCKETS.set(key, { count: 1, resetAt: nowMs + RATE_LIMIT_WINDOW_MS });
    return { allowed: true, retryAfter: 0 };
  }
  if (existing.count >= limit) {
    const retryAfter = Math.max(1, Math.ceil((existing.resetAt - nowMs) / 1000));
    return { allowed: false, retryAfter };
  }
  existing.count += 1;
  return { allowed: true, retryAfter: 0 };
}

const NEGATIVE_CACHEABLE_ERRORS = new Set([
  'profile_not_found',
  'profile_private',
  'game_not_found',
]);

const VANITY_RE = /^[a-zA-Z0-9_-]{2,64}$/;
const APINAME_RE = /^[A-Za-z0-9_.-]{1,64}$/;
const STEAMID3_RE = /^\[?U:1:(\d{1,10})\]?$/i;
const LABELED_ID_RE = /^(?:(?:我的|您的)?好友代码|friend\s*code|steam\s*id(?:64)?)\s*[:：#]?\s*(\d{1,17})$/i;

const INVALID_INPUT_MSG =
  '无法识别该 Steam 标识。请输入 17 位 SteamID64、Steam 好友代码、Steam 个人主页链接或自定义主页名。';

function isValidSteamId64(value) {
  if (!/^\d{17}$/.test(value)) return false;
  try {
    const num = BigInt(value);
    return num >= STEAM_ID64_BASE && num <= STEAM_ID64_MAX;
  } catch {
    return false;
  }
}

function accountIdToSteamId64(digits) {
  if (!/^\d{1,10}$/.test(digits)) return null;
  try {
    const num = BigInt(digits);
    if (num < 1n || num > 0xffffffffn) return null;
    return (STEAM_ID64_BASE + num).toString();
  } catch {
    return null;
  }
}

function parseNumericSteamId(digits) {
  if (digits.length === 17) {
    if (isValidSteamId64(digits)) {
      return { ok: true, kind: 'steamid', steamId: digits };
    }
    return {
      ok: false,
      error: 'invalid_input',
      message: '17 位 SteamID64 数值范围无效，请核对后重试。',
    };
  }
  if (digits.length <= 10) {
    const steamId = accountIdToSteamId64(digits);
    if (steamId) return { ok: true, kind: 'friend_code', steamId };
  }
  return {
    ok: false,
    error: 'invalid_input',
    message: '数字位数不符合 17 位 SteamID64 或好友代码，请核对后重试。',
  };
}

/**
 * 解析玩家输入的 Steam 账号标识。
 * 支持：17 位 SteamID64、好友代码、SteamID3、steamcommunity.com 主页链接、自定义主页名。
 */
export function parseSteamInput(raw) {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'invalid_input', message: INVALID_INPUT_MSG };
  }
  const cleaned = raw.trim().replace(/^["'<]+|["'>]+$/g, '').trim();
  if (!cleaned || cleaned.length > 200) {
    return { ok: false, error: 'invalid_input', message: INVALID_INPUT_MSG };
  }

  // 1. SteamID3（[U:1:123456] 或 U:1:123456）
  const id3Match = cleaned.match(STEAMID3_RE);
  if (id3Match) {
    const steamId = accountIdToSteamId64(id3Match[1]);
    if (steamId) return { ok: true, kind: 'steamid3', steamId };
    return { ok: false, error: 'invalid_input', message: INVALID_INPUT_MSG };
  }

  // 2. Steam 社区主页链接
  const looksLikeUrl = /^https?:\/\//i.test(cleaned) || /^(?:www\.)?steamcommunity\.com\//i.test(cleaned);
  if (looksLikeUrl) {
    let parsedUrl;
    try {
      parsedUrl = new URL(/^https?:\/\//i.test(cleaned) ? cleaned : `https://${cleaned}`);
    } catch {
      return { ok: false, error: 'invalid_input', message: INVALID_INPUT_MSG };
    }
    const host = parsedUrl.hostname.toLowerCase();
    if (host !== 'steamcommunity.com' && host !== 'www.steamcommunity.com') {
      return {
        ok: false,
        error: 'invalid_input',
        message: '仅支持 steamcommunity.com 的个人主页链接（/profiles/... 或 /id/...）。',
      };
    }
    const segments = parsedUrl.pathname.split('/').filter(Boolean);
    if (segments.length >= 2 && segments[0].toLowerCase() === 'profiles') {
      const candidate = segments[1].trim();
      if (isValidSteamId64(candidate)) {
        return { ok: true, kind: 'profile_url', steamId: candidate };
      }
      return {
        ok: false,
        error: 'invalid_input',
        message: '主页链接中的 SteamID64 格式无效，请检查后重试。',
      };
    }
    if (segments.length >= 2 && segments[0].toLowerCase() === 'id') {
      let vanity = segments[1].trim();
      try {
        vanity = decodeURIComponent(vanity).trim();
      } catch {
        return { ok: false, error: 'invalid_input', message: INVALID_INPUT_MSG };
      }
      if (VANITY_RE.test(vanity)) {
        return { ok: true, kind: 'vanity_url', vanity };
      }
      return {
        ok: false,
        error: 'invalid_input',
        message: '主页链接中的自定义名称格式无效，请检查后重试。',
      };
    }
    return {
      ok: false,
      error: 'invalid_input',
      message: '请粘贴完整的 Steam 个人主页链接（含 /profiles/数字 或 /id/自定义名）。',
    };
  }

  // 2.5 带常见中文/英文标签的好友代码或 SteamID（例如「好友代码：123456」）
  const labeledMatch = cleaned.match(LABELED_ID_RE);
  if (labeledMatch) {
    return parseNumericSteamId(labeledMatch[1]);
  }

  // 包含 URL 分隔符或空白字符的非链接输入直接拒绝
  if (/[\s/:.?#\\]/.test(cleaned)) {
    return { ok: false, error: 'invalid_input', message: INVALID_INPUT_MSG };
  }

  // 3. 纯数字：17 位 SteamID64 或 1-10 位好友代码
  if (/^\d+$/.test(cleaned)) {
    return parseNumericSteamId(cleaned);
  }

  // 4. 自定义主页名（Vanity URL）
  if (VANITY_RE.test(cleaned)) {
    return { ok: true, kind: 'vanity', vanity: cleaned };
  }

  return { ok: false, error: 'invalid_input', message: INVALID_INPUT_MSG };
}

/**
 * 从 Steam GetPlayerAchievements 响应中提取已解锁成就映射（apiName -> unlocktime 秒）。
 */
export function extractUnlockedMap(playerstats) {
  const unlocked = Object.create(null);
  const list = playerstats && Array.isArray(playerstats.achievements) ? playerstats.achievements : [];
  for (const item of list) {
    if (!item || item.achieved !== 1) continue;
    const name = typeof item.apiname === 'string' ? item.apiname.trim() : '';
    if (!name || !APINAME_RE.test(name)) continue;
    const ts = Number(item.unlocktime);
    unlocked[name] = Number.isFinite(ts) && ts > 0 ? Math.floor(ts) : 0;
  }
  return unlocked;
}

/**
 * 将 Steam 成就接口异常响应归类为前端可读的中文错误。
 */
export function classifyAchievementsError(achRes, summaryPlayer, summaryChecked, summaryStatus = 0) {
  if (achRes.status === 429) {
    return {
      status: 429,
      error: 'rate_limited',
      message: 'Steam 接口请求过于频繁，请稍后再试。',
    };
  }
  const hasPlayerStats = Boolean(achRes.data && typeof achRes.data === 'object' && achRes.data.playerstats);
  if (
    achRes.status === 401 ||
    summaryStatus === 401 ||
    (achRes.status === 403 && !hasPlayerStats && (summaryStatus === 403 || !summaryChecked))
  ) {
    return {
      status: 502,
      error: 'upstream_auth_error',
      message: 'Steam 同步服务密钥异常，请稍后再试或联系站长检查配置。',
    };
  }

  const errText = String(achRes.data?.playerstats?.error || '').toLowerCase();

  // 先核对账号是否存在（Summary 成功返回空数组表示 SteamID 不存在）
  if (summaryChecked && !summaryPlayer) {
    return {
      status: 404,
      error: 'profile_not_found',
      message: '未找到该 Steam 账号，请检查 SteamID64 或好友代码是否输入正确。',
    };
  }

  if (
    achRes.status === 403 ||
    errText.includes('private') ||
    errText.includes('not public') ||
    (summaryPlayer && summaryPlayer.communityvisibilitystate !== 3 && achRes.status >= 400)
  ) {
    return {
      status: 403,
      error: 'profile_private',
      message:
        '该 Steam 账号的「我的个人资料」或「游戏详情」未设为公开。请在 Steam 个人资料 → 编辑个人资料 → 隐私设置中将两项均改为公开，保存后重试。',
    };
  }

  if (
    achRes.status === 400 ||
    errText.includes('no stats') ||
    errText.includes('does not own') ||
    errText.includes('requested app')
  ) {
    return {
      status: 404,
      error: 'game_not_found',
      message:
        '未查到该账号的《影之刃零》成就记录。请确认已拥有并启动过游戏，且 Steam 隐私设置中的「游戏详情」已设为公开。',
    };
  }

  return {
    status: 502,
    error: 'upstream_error',
    message: 'Steam 服务暂时不可用，请稍后再试。',
  };
}

export function jsonResponse(body, status, reqUrl, extraHeaders = {}) {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    ...extraHeaders,
  });
  if (reqUrl && reqUrl.hostname && reqUrl.hostname.endsWith('.workers.dev')) {
    headers.set('X-Robots-Tag', 'noindex');
  }
  return new Response(JSON.stringify(body), { status, headers });
}

async function fetchSteamJson(url, fetchImpl, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    let data = null;
    try {
      data = await res.json();
    } catch {
      data = null;
    }
    return { ok: res.ok, status: res.status, data };
  } catch (err) {
    const isTimeout = err && err.name === 'AbortError';
    return {
      ok: false,
      status: 0,
      networkError: isTimeout ? 'timeout' : 'network',
      data: null,
    };
  } finally {
    clearTimeout(timer);
  }
}

async function putEdgeCache(cache, cacheKey, payload, ttlSeconds, ctx) {
  if (!cache) return;
  const cacheResponse = new Response(JSON.stringify(payload), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': `public, max-age=${ttlSeconds}`,
    },
  });
  const putPromise = Promise.resolve(cache.put(cacheKey, cacheResponse)).catch(() => {});
  if (ctx && typeof ctx.waitUntil === 'function') {
    ctx.waitUntil(putPromise);
  } else {
    await putPromise;
  }
}

async function resolveVanity(vanity, apiKey, fetchImpl, timeoutMs, cache, ctx, opts = {}) {
  const force = Boolean(opts.force);
  const now = typeof opts.now === 'function' ? opts.now : () => Date.now();
  const vanityKey = cache
    ? new Request(`https://pbz-steam-cache.internal/v1/vanity/${encodeURIComponent(vanity.toLowerCase())}`, {
        method: 'GET',
      })
    : null;

  if (cache && vanityKey) {
    try {
      const cached = await cache.match(vanityKey);
      if (cached) {
        const cachedData = await cached.json();
        if (cachedData && cachedData.ok === true && isValidSteamId64(String(cachedData.steamId || ''))) {
          return { ok: true, steamId: String(cachedData.steamId) };
        }
        if (cachedData && cachedData.ok === false && cachedData.error === 'profile_not_found') {
          const cachedAt = Number(cachedData.fetchedAt) || 0;
          const withinCooldown = cachedAt > 0 && now() - cachedAt < ERROR_FORCE_COOLDOWN_MS;
          if (!force || withinCooldown) {
            return {
              ok: false,
              status: 404,
              error: 'profile_not_found',
              message:
                typeof cachedData.message === 'string' && cachedData.message
                  ? cachedData.message
                  : '未找到该 Steam 自定义主页名，请核对拼写，或改用 17 位 SteamID64 / 好友代码。',
            };
          }
        }
      }
    } catch {
      // 忽略边缘缓存读取异常，直接回源 Steam
    }
  }

  const url = `${STEAM_API_BASE}/ISteamUser/ResolveVanityURL/v1/?key=${encodeURIComponent(apiKey)}&vanityurl=${encodeURIComponent(vanity)}`;
  const res = await fetchSteamJson(url, fetchImpl, timeoutMs);
  if (res.networkError) {
    return {
      ok: false,
      status: 504,
      error: res.networkError === 'timeout' ? 'upstream_timeout' : 'upstream_error',
      message:
        res.networkError === 'timeout'
          ? '连接 Steam 接口超时，请稍后再试。'
          : '连接 Steam 接口失败，请稍后再试。',
    };
  }
  if (res.status === 429) {
    return { ok: false, status: 429, error: 'rate_limited', message: 'Steam 接口请求过于频繁，请稍后再试。' };
  }
  if (res.status === 401 || res.status === 403) {
    return {
      ok: false,
      status: 502,
      error: 'upstream_auth_error',
      message: 'Steam 同步服务密钥异常，请稍后再试或联系站长检查配置。',
    };
  }
  const resp = res.data?.response;
  if (res.ok && resp?.success === 1 && isValidSteamId64(String(resp.steamid || ''))) {
    const steamId = String(resp.steamid);
    await putEdgeCache(cache, vanityKey, { ok: true, steamId }, VANITY_CACHE_TTL_SECONDS, ctx);
    return { ok: true, steamId };
  }
  if (resp?.success === 42) {
    const message = '未找到该 Steam 自定义主页名，请核对拼写，或改用 17 位 SteamID64 / 好友代码。';
    await putEdgeCache(
      cache,
      vanityKey,
      { ok: false, error: 'profile_not_found', message, fetchedAt: now() },
      VANITY_NEGATIVE_TTL_SECONDS,
      ctx
    );
    return {
      ok: false,
      status: 404,
      error: 'profile_not_found',
      message,
    };
  }
  return {
    ok: false,
    status: 502,
    error: 'upstream_error',
    message: '解析 Steam 主页名称失败，请稍后再试。',
  };
}

export async function handleSteamAchievementsRequest(request, env, ctx, options = {}) {
  const reqUrl = new URL(request.url);
  if (request.method !== 'GET') {
    return jsonResponse(
      { error: 'method_not_allowed', message: '仅支持 GET 请求。' },
      405,
      reqUrl,
      { Allow: 'GET' }
    );
  }

  const fetchSite = (request.headers.get('Sec-Fetch-Site') || '').trim().toLowerCase();
  if (fetchSite === 'cross-site') {
    return jsonResponse(
      { error: 'forbidden', message: '不允许跨站调用 Steam 同步接口。' },
      403,
      reqUrl
    );
  }

  const originHeader = (request.headers.get('Origin') || '').trim();
  if (originHeader) {
    let originParsed = null;
    try { originParsed = new URL(originHeader); } catch { originParsed = null; }
    if (!originParsed || originParsed.origin !== reqUrl.origin) {
      return jsonResponse(
        { error: 'forbidden', message: '不允许跨站调用 Steam 同步接口。' },
        403,
        reqUrl
      );
    }
  }

  const apiKey = env && typeof env.STEAM_API_KEY === 'string' ? env.STEAM_API_KEY.trim() : '';
  if (!apiKey) {
    return jsonResponse(
      {
        error: 'service_unconfigured',
        message: '站点尚未配置 Steam 同步服务密钥，暂无法同步；本地进度不受影响。',
      },
      503,
      reqUrl
    );
  }

  const now = options.now || (() => Date.now());
  if (options.rateLimit !== false) {
    const rl = consumeRateLimit(getClientRateKey(request), now(), options.rateLimitMax);
    if (!rl.allowed) {
      return jsonResponse(
        { error: 'rate_limited', message: '请求过于频繁，请稍后再试。' },
        429,
        reqUrl,
        { 'Retry-After': String(rl.retryAfter) }
      );
    }
  }

  const parsed = parseSteamInput(reqUrl.searchParams.get('id') || '');
  if (!parsed.ok) {
    return jsonResponse({ error: parsed.error, message: parsed.message }, 400, reqUrl);
  }

  const fetchImpl = options.fetchImpl || fetch;
  const timeoutMs = options.timeoutMs || UPSTREAM_TIMEOUT_MS;
  const cache = options.cache !== undefined
    ? options.cache
    : (typeof caches !== 'undefined' && caches.default ? caches.default : null);
  const force = reqUrl.searchParams.get('force') === '1';

  let steamId = parsed.steamId || '';
  if (!steamId && parsed.vanity) {
    const resolved = await resolveVanity(parsed.vanity, apiKey, fetchImpl, timeoutMs, cache, ctx, { force, now });
    if (!resolved.ok) {
      return jsonResponse({ error: resolved.error, message: resolved.message }, resolved.status, reqUrl);
    }
    steamId = resolved.steamId;
  }

  const cacheKey = new Request(`https://pbz-steam-cache.internal/v1/achievements/${steamId}`, {
    method: 'GET',
  });

  let cachedEntry = null;
  if (cache) {
    try {
      const cached = await cache.match(cacheKey);
      if (cached) {
        cachedEntry = await cached.json();
      }
    } catch {
      // 忽略边缘缓存读取异常，直接回源 Steam
    }
  }

  if (cachedEntry && typeof cachedEntry === 'object') {
    const cachedAt = Number(cachedEntry.fetchedAt) || 0;
    const cooldownMs = cachedEntry.__pbzCacheError ? ERROR_FORCE_COOLDOWN_MS : FORCE_COOLDOWN_MS;
    const withinForceCooldown = cachedAt > 0 && now() - cachedAt < cooldownMs;
    if (!force || withinForceCooldown) {
      if (cachedEntry.__pbzCacheError) {
        return jsonResponse(
          { error: cachedEntry.error, message: cachedEntry.message },
          Number(cachedEntry.status) || 400,
          reqUrl,
          { 'X-PBZ-Cache': 'HIT' }
        );
      }
      return jsonResponse(cachedEntry, 200, reqUrl, { 'X-PBZ-Cache': 'HIT' });
    }
  }

  const stalePersonaName =
    cachedEntry && !cachedEntry.__pbzCacheError && typeof cachedEntry.personaName === 'string'
      ? cachedEntry.personaName
      : '';

  const achUrl =
    `${STEAM_API_BASE}/ISteamUserStats/GetPlayerAchievements/v1/` +
    `?key=${encodeURIComponent(apiKey)}&steamid=${encodeURIComponent(steamId)}&appid=${STEAM_APP_ID}`;
  const summaryUrl =
    `${STEAM_API_BASE}/ISteamUser/GetPlayerSummaries/v2/` +
    `?key=${encodeURIComponent(apiKey)}&steamids=${encodeURIComponent(steamId)}`;

  const [achRes, summaryRes] = await Promise.all([
    fetchSteamJson(achUrl, fetchImpl, timeoutMs),
    fetchSteamJson(summaryUrl, fetchImpl, timeoutMs),
  ]);

  if (achRes.networkError) {
    return jsonResponse(
      {
        error: achRes.networkError === 'timeout' ? 'upstream_timeout' : 'upstream_error',
        message:
          achRes.networkError === 'timeout'
            ? '请求 Steam 成就接口超时，请稍后再试。'
            : '连接 Steam 成就接口失败，请稍后再试。',
      },
      504,
      reqUrl
    );
  }

  const summaryPlayers = Array.isArray(summaryRes.data?.response?.players)
    ? summaryRes.data.response.players
    : null;
  const summaryChecked = summaryRes.ok && summaryPlayers !== null;
  const summaryPlayer = summaryChecked ? summaryPlayers[0] || null : null;

  if (!achRes.ok || !achRes.data?.playerstats?.success) {
    const classified = classifyAchievementsError(achRes, summaryPlayer, summaryChecked, summaryRes.status);
    if (cache && NEGATIVE_CACHEABLE_ERRORS.has(classified.error)) {
      await putEdgeCache(
        cache,
        cacheKey,
        {
          __pbzCacheError: true,
          status: classified.status,
          error: classified.error,
          message: classified.message,
          fetchedAt: now(),
        },
        ERROR_CACHE_TTL_SECONDS,
        ctx
      );
    }
    return jsonResponse(
      { error: classified.error, message: classified.message },
      classified.status,
      reqUrl
    );
  }

  const personaName = summaryChecked
    ? (summaryPlayer && typeof summaryPlayer.personaname === 'string'
      ? summaryPlayer.personaname.trim().slice(0, 128)
      : '')
    : stalePersonaName;
  const payload = {
    steamId,
    personaName,
    fetchedAt: now(),
    unlocked: extractUnlockedMap(achRes.data.playerstats),
  };

  if (cache) {
    const ttl = summaryChecked || Boolean(personaName)
      ? EDGE_CACHE_TTL_SECONDS
      : DEGRADED_CACHE_TTL_SECONDS;
    await putEdgeCache(cache, cacheKey, payload, ttl, ctx);
  }

  return jsonResponse(payload, 200, reqUrl, {
    'X-PBZ-Cache': force ? 'BYPASS' : 'MISS',
  });
}

