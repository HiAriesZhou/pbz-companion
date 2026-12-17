/**
 * 红绿灯｜《影之刃零》江湖指南 — Cloudflare Worker 入口
 *
 * Cloudflare workerd 要求入口模块的命名导出必须为 function 或 ExportedHandler，
 * 因此所有常量与可单测逻辑均放在 worker-steam.js，本文件仅保留默认导出。
 */

import { handleSteamAchievementsRequest, jsonResponse } from './worker-steam.js';

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === '/api/steam/achievements') {
      return handleSteamAchievementsRequest(request, env, ctx);
    }
    if (url.pathname.startsWith('/api/')) {
      return jsonResponse({ error: 'not_found', message: '接口不存在。' }, 404, url);
    }
    if (env && env.ASSETS && typeof env.ASSETS.fetch === 'function') {
      return env.ASSETS.fetch(request);
    }
    return new Response('Not Found', { status: 404 });
  },
};
