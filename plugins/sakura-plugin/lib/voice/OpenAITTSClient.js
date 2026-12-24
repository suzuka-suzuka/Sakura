import { createRouteExecutionPlan, executeRoutePlan } from "../AIUtils/providerRouter.js";

function speechEndpoint(baseURL) {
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
  url.pathname = path.endsWith("/audio/speech") ? path : `${path}/audio/speech`;
  return url.href;
}

async function requestSpeech({ baseURL, apiKey, model, timeoutMs }, { voice, speed }, input) {
  const url = speechEndpoint(baseURL);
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
