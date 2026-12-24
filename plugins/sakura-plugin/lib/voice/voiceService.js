import { generateOpenAITTS } from "./OpenAITTSClient.js";
import { DEFAULT_BASE_URL, downloadAudio, generateVoxCPMVoice, uploadReferenceAudio } from "./VoxCPMClient.js";
import { loadAudioSource } from "./referenceAudio.js";

export const MAX_TEXT_LENGTH = 180;

export function cleanText(text = "") {
  return String(text || "").replace(/\r\n/g, "\n").trim();
}

export function getVoiceRoles(config) {
  if (!Array.isArray(config.roles)) return [];
  return config.roles.filter((role) => {
    if (!cleanText(role?.name)) return false;
    if (role.engine === "openai") return true;
    if (role.engine && role.engine !== "voxcpm") return false;
    return Boolean(cleanText(role.prompt) || cleanText(role.referenceAudioPath));
  });
}

export function findVoiceRole(config, name) {
  const roleName = cleanText(name);
  return getVoiceRoles(config).find((role) => cleanText(role.name) === roleName) || null;
}

async function generateVoxCPMAudio(role, text) {
  const voicePrompt = cleanText(role.prompt);
  const source = cleanText(role.referenceAudioPath);
  let referenceAudio = null;
  if (source) {
    try {
      const record = await loadAudioSource(source);
      if (record) referenceAudio = await uploadReferenceAudio(DEFAULT_BASE_URL, record);
    } catch (error) {
      logger.warn(`[VoxCPM] 参考语音不可用：${error.message}`);
    }
    if (!referenceAudio && !voicePrompt) {
      throw new Error(`语音角色「${role.name}」的参考语音不可用。`);
    }
  }
  const result = await generateVoxCPMVoice({ text, voicePrompt, referenceAudio, normalize: true });
  return downloadAudio(result.audioUrl);
}

export async function sendVoice(e, role, text) {
  const audio = role.engine === "openai"
    ? await generateOpenAITTS(role, text, e.self_id ?? e.bot?.self_id)
    : await generateVoxCPMAudio(role, text);
  const sent = await e.reply(segment.record(`base64://${audio.toString("base64")}`));
  if (sent === false || sent === null) throw new Error("语音消息发送失败。");
}
