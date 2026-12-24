import { createRouteExecutionPlan, executeRoutePlan } from "../AIUtils/providerRouter.js";
import { providerCredentials } from "../AIUtils/aiModels.js";

function ttsEndpoint(baseURL, endpoint) {
  let url;
  try {
    url = new URL(baseURL?.trim() || "https://api.openai.com/v1");
  } catch {
    throw new Error("语音供应商的 API 地址无效。");
  }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) {
    throw new Error("请使用不含账号密码的 HTTP 或 HTTPS 语音接口地址。");
  }

  // 保留中转站的路径前缀，也允许直接填写完整的语音接口地址。
  const path = url.pathname.replace(/\/+$/, "") || "/v1";
  url.pathname = path.replace(/\/audio\/speech$/, "") + endpoint;
  return url;
}

// 只返回选单需要的字段。部分服务将核心预设与完整音色库分开返回。
function normalizeVoices(payload) {
  const voices = new Map();
  const text = (value) => typeof value === "string" ? value.trim() : "";
  function add(items, group = "", language = "") {
    if (!Array.isArray(items)) return;
    for (const item of items) {
      const id = text(item) || text(item?.voice) || text(item?.id);
      if (!id || voices.has(id)) continue;
      const aliases = Array.isArray(item.aliases) ? item.aliases.map(text).filter(Boolean) : [];
      const name = text(item.name_zh) || text(item.name) || aliases.find(alias => /\p{Script=Han}/u.test(alias)) || aliases[0] || id;
      voices.set(id, {
        id, name, aliases,
        group: text(item.group) || group,
        language: text(item.prompt_lang) || text(item.language) || language,
        description: text(item.description),
      });
    }
  }
  add(payload?.core_presets);
  add(payload?.azurlane_all, "碧蓝航线");
  add(payload?.azurlane_zh_presets, "碧蓝航线", "zh");
  add(Array.isArray(payload) ? payload : payload?.voices ?? payload?.data);
  return [...voices.values()];
}

export async function listOpenAITTSVoices(provider) {
  const keys = providerCredentials(provider);
  if (!keys.length) throw new Error("请先配置语音供应商的 API Key。");
  const url = ttsEndpoint(provider.baseURL, "/voices");
  url.searchParams.set("all", "true");
  const signal = AbortSignal.timeout(15000);
  // 查询音色不参与语音合成的轮询与冷却，鉴权失败或限流时可换用备用 Key。
  for (const { apiKey } of keys) {
    let response;
    let payload;
    try {
      response = await fetch(url, {
        headers: { Authorization: `Bearer ${apiKey}` },
        redirect: "error",
        signal,
      });
      if (response.ok) payload = await response.json();
      else await response.body?.cancel();
    } catch {
      if (signal.aborted) throw new Error("获取音色超时，请稍后重试。");
      throw new Error("无法读取供应商的音色列表，可手动填写音色 ID。");
    }
    if (response.ok) {
      const voices = normalizeVoices(payload);
      if (!voices.length) throw new Error("供应商未返回可用音色，可手动填写音色 ID。");
      return voices;
    }
    if ([401, 403, 429].includes(response.status)) continue;
    if ([404, 405].includes(response.status)) throw new Error("供应商未提供音色列表，可手动填写音色 ID。");
    throw new Error(`获取音色失败（HTTP ${response.status}），请稍后重试。`);
  }
  throw new Error("获取音色时鉴权失败或请求受限，请检查供应商的 API Key 或稍后重试。");
}

async function requestSpeech({ baseURL, apiKey, model, timeoutMs }, { voice, speed }, input) {
  const url = ttsEndpoint(baseURL, "/audio/speech").href;
  const signal = AbortSignal.timeout(timeoutMs);
  let response;
  let audio;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ model, voice, input, response_format: "mp3", speed }),
      signal,
      redirect: "error",
    });
    if (response.ok) {
      audio = Buffer.from(await response.arrayBuffer());
    } else {
      await response.body?.cancel();
    }
  } catch {
    if (signal.aborted) throw signal.reason;
    throw new Error("无法连接语音服务，请稍后再试。");
  }

  // 只传递路由所需的状态和重试信息，避免将上游回显的密钥或正文发到群里。
  if (!response.ok) {
    const error = new Error(`语音接口请求失败（HTTP ${response.status}）。`);
    error.status = response.status;
    error.headers = response.headers;
    throw error;
  }
  const type = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  const isMp3 = audio.toString("latin1", 0, 3) === "ID3" || (audio[0] === 0xff && (audio[1] & 0xe0) === 0xe0);
  if (audio.length < 4 || !isMp3 || (type && !type.startsWith("audio/") && type !== "application/octet-stream")) {
    throw new Error("语音接口未返回音频。");
  }
  return audio;
}

export async function generateOpenAITTS(role, text, selfId) {
  if (!role.voice?.trim()) throw new Error("请为语音角色填写音色 ID。");
  const speed = role.speed ?? 1;
  if (!Number.isFinite(speed) || speed < 0.25 || speed > 4) throw new Error("语速应在 0.25 到 4 之间。");
  const plan = createRouteExecutionPlan(role.ttsModels, { kind: "tts", protocol: "openai", selfId });
  if (!plan.attempts.length) {
    throw new Error("语音模型缺少可用的 OpenAI 兼容供应商或 API Key。");
  }
  const result = await executeRoutePlan({
    plan,
    run: ({ requestConfig }) => requestSpeech(requestConfig, { voice: role.voice.trim(), speed }, text),
  });
  if (result.ok) return result.value;
  if (result.error?.name === "TimeoutError") throw new Error("语音生成超时，请稍后再试。");
  throw result.error;
}
