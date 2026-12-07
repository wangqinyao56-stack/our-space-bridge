/**
 * 熊猫(api520.pro) + 宅恋(az.zlapi.vip) API client
 *
 * Local dev: routes through proxy (Clash Verge) for GFW bypass.
 * Docker/Sealos: direct HTTPS (DISABLE_PROXY=true)
 */

import http from "node:http";
import https from "node:https";

const JIUSHI_KEY = "sk-9tW7t8uohvRHJejvsIEItEas96FWZbqfrMKiQ13PUv4ssZSG";
const JIUSHI_HOST = "api520.pro";
const JIUSHI_MODEL = "熊猫-A-29-claude-opus-4.6";

// 宅恋中转（az.zlapi.vip）——佳佳亲密/日常/小屋专用（玖时企业按量已下架）
const ZILIAN_HOST = "az.zlapi.vip";
const ZILIAN_KEY = "sk-dK9NfGM74MzxlarngZe03AuixlUvPu5g1NFJQ5YVm6YcRJoV";
const ZILIAN_MODEL = "[0.07]报用鹿/claude-opus-4.6";

// nodexapi 中转（api.nodexapi.it.com）——佳佳亲密空间专用（特渠 thinking 4-6 能跑露骨，佳佳自己的 key，temp0.65）
const NODEX_HOST = "api.nodexapi.it.com";
const NODEX_KEY = "sk-8enjKaDAv6DzJdRs9gKFK5H64EMdcjNANtUbmmGrQcD4cIen";
const NODEX_MODEL = "按次-特渠-claude-opus-4-6-thinking";

const PROXY_HOST = process.env.PROXY_HOST || "127.0.0.1";
const PROXY_PORT = parseInt(process.env.PROXY_PORT || "7897", 10);
const DISABLE_PROXY = process.env.DISABLE_PROXY === "true";

// ── Direct HTTPS (Docker/Sealos) ──

function directRequest({ body, timeoutMs, host, key }) {
  return new Promise((resolve, reject) => {
    const req = https.request({
      host,
      path: "/v1/chat/completions",
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${key}`,
      },
      timeout: timeoutMs,
    }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => {
        if (res.statusCode !== 200) {
          const errBody = Buffer.concat(chunks).toString().slice(0, 300);
          reject(new Error(`${host} ${res.statusCode}: ${errBody}`));
          return;
        }
        try {
          const data = JSON.parse(Buffer.concat(chunks).toString());
          const reply = data.choices?.[0]?.message?.content?.trim() || "";
          if (!reply) reject(new Error("Empty response"));
          else resolve(reply);
        } catch (e) {
          reject(e);
        }
      });
    });
    req.on("error", reject);
    req.on("timeout", () => { req.destroy(); reject(new Error("Timeout")); });
    req.write(body);
    req.end();
  });
}

// ── Proxy (local dev) ──

function proxyRequest({ body, timeoutMs, host, key }) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: PROXY_HOST, port: PROXY_PORT, method: "CONNECT",
      path: `${host}:443`,
      headers: { Host: `${host}:443` },
    });
    req.on("connect", (res, socket) => {
      if (res.statusCode !== 200) {
        reject(new Error(`Proxy CONNECT failed: ${res.statusCode}`));
        return;
      }
      const r = https.request({
        method: "POST",
        host, port: 443,
        path: "/v1/chat/completions",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${key}`,
        },
        socket,
        timeout: timeoutMs,
      }, (resp) => {
        const chunks = [];
        resp.on("data", (c) => chunks.push(c));
        resp.on("end", () => {
          if (resp.statusCode !== 200) {
            const errBody = Buffer.concat(chunks).toString().slice(0, 300);
            reject(new Error(`${host} ${resp.statusCode}: ${errBody}`));
            return;
          }
          try {
            const data = JSON.parse(Buffer.concat(chunks).toString());
            const reply = data.choices?.[0]?.message?.content?.trim() || "";
            if (!reply) reject(new Error("Empty response"));
            else resolve(reply);
          } catch (e) {
            reject(e);
          }
        });
      });
      r.on("error", reject);
      r.on("timeout", () => { r.destroy(); reject(new Error("Timeout")); });
      r.write(body);
      r.end();
    });
    req.on("error", reject);
    req.end();
  });
}

// ── Public API ──

/**
 * Ask Claude via 玖时.
 * @param {object} opts
 * @param {string} opts.systemPrompt
 * @param {string} opts.userContent
 * @param {Array<{role:string,content:string}>} [opts.history]
 * @param {string} [opts.model]        - Default: [k]claude-sonnet-4-6
 * @param {number} [opts.maxTokens]    - Default: 800
 * @param {number} [opts.temperature]  - Default: 0.65
 * @param {number} [opts.timeoutMs]    - Default: 60000
 * @param {string} [opts.imageBase64]
 * @param {string} [opts.imageMime]
 */
export async function askClaude(opts = {}) {
  const {
    systemPrompt,
    userContent,
    history = [],
    model,
    maxTokens = 800,
    temperature = 0.65,
    timeoutMs = 180000,
    imageBase64,
    imageMime,
    useZilian = false,
    useNodex = false,
  } = opts;

  // nodexapi(亲密) / 宅恋(日常小屋) / 熊猫(旧) 三分派
  const host = useNodex ? NODEX_HOST : (useZilian ? ZILIAN_HOST : JIUSHI_HOST);
  const key = useNodex ? NODEX_KEY : (useZilian ? ZILIAN_KEY : JIUSHI_KEY);
  const resolvedModel = model || (useNodex ? NODEX_MODEL : (useZilian ? ZILIAN_MODEL : JIUSHI_MODEL));

  if (!systemPrompt || !userContent) {
    throw new Error("systemPrompt and userContent are required");
  }

  function buildUserContent(text) {
    if (!imageBase64) return text;
    const parts = [];
    if (text) parts.push({ type: "text", text });
    // OpenAI 兼容接口用 image_url（不是 Anthropic 的 source），否则图片会被中转丢弃
    const mime = imageMime && imageMime !== "image/*" ? imageMime : "image/jpeg";
    parts.push({
      type: "image_url",
      image_url: { url: `data:${mime};base64,${imageBase64}` },
    });
    return parts;
  }

  const messages = [
    { role: "system", content: systemPrompt },
    ...history,
    { role: "user", content: buildUserContent(userContent) },
  ];

  const body = JSON.stringify({
    model: resolvedModel,
    max_tokens: maxTokens,
    temperature,
    messages,
  });

  const requestFn = DISABLE_PROXY ? directRequest : proxyRequest;

  // 429 限流 / 5xx 源服务器抖动(520/522) 退避重试：限流 quota reset 1s、源抖动是概率性的，指数退避多试几次就过
  const MAX_RETRIES = 4;
  let lastErr;
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      return await requestFn({ body, timeoutMs, host, key });
    } catch (err) {
      lastErr = err;
      const msg = String(err?.message || "");
      const isRetryable = msg.includes("429") || / 5\d\d:/.test(msg);
      if (!isRetryable || attempt >= MAX_RETRIES) {
        throw lastErr;
      }
      const waitMs = 2000 * Math.pow(2, attempt);
      console.error(`[api2d] ${msg.includes("429") ? "429限流" : "5xx源抖动"}，${waitMs}ms 后重试 (${attempt + 1}/${MAX_RETRIES})`);
      await new Promise((r) => setTimeout(r, waitMs));
    }
  }
  throw lastErr;
}
