import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import Setting from "../lib/setting.js";
import { originalPluginRoot } from "../lib/path.js";
import { loadAudioSource, mimeFromFileName } from "../lib/voice/referenceAudio.js";
import { cleanText, findVoiceRole, getVoiceRoles, MAX_TEXT_LENGTH, sendVoice } from "../lib/voice/voiceService.js";

const COMMAND_REG = /^#?(?:(\S{1,40})?说)\s+(\S[\s\S]*)$/u;
const ADD_ROLE_REG = /^#?添加语音(?:角色)?\s*(\S{1,40})(?:\s+([\s\S]+))?$/u;
const DELETE_ROLE_REG = /^#?删除语音(?:角色)?\s*(.{1,40})$/u;
const LIST_ROLE_REG = /^#?语音角色列表$/u;
const MAX_REFERENCE_AUDIO_SECONDS = 30;
const ROLE_AUDIO_DIR = path.join(originalPluginRoot, "data", "voxcpm-voice", "roles");

function sanitizeRoleName(name = "") {
  return cleanText(name).replace(/[<>:"/\\|?*\u0000-\u001F]/g, "_");
}

function ensureRoleAudioDir() {
  if (!fs.existsSync(ROLE_AUDIO_DIR)) {
    fs.mkdirSync(ROLE_AUDIO_DIR, { recursive: true });
  }
}

function removeRoleAudioFile(filePath) {
  if (!filePath) {
    return;
  }

  const resolvedFile = path.resolve(filePath);
  const resolvedDir = path.resolve(ROLE_AUDIO_DIR);
  if (!resolvedFile.startsWith(`${resolvedDir}${path.sep}`)) {
    return;
  }

  if (fs.existsSync(resolvedFile)) {
    fs.rmSync(resolvedFile, { force: true });
  }
}

function isAudioFileName(fileName = "") {
  return /\.(amr|wav|mp3|m4a|ogg|opus|flac)$/i.test(String(fileName || ""));
}

function detectAudioExt(buffer, fallbackExt = ".wav") {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4) {
    return fallbackExt;
  }

  const header = buffer.subarray(0, 12).toString("ascii");
  if (header.startsWith("#!AMR")) return ".amr";
  if (header.startsWith("RIFF")) return ".wav";
  if (header.startsWith("ID3") || (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0)) return ".mp3";
  if (header.startsWith("OggS")) return ".ogg";
  if (header.startsWith("fLaC")) return ".flac";
  return fallbackExt;
}

function convertToWav(inputPath, outputPath) {
  const result = spawnSync("ffmpeg", [
    "-y",
    "-hide_banner",
    "-loglevel",
    "error",
    "-i",
    inputPath,
    "-ar",
    "16000",
    "-ac",
    "1",
    "-c:a",
    "pcm_s16le",
    outputPath,
  ], {
    encoding: "utf8",
  });

  return result.status === 0 && fs.existsSync(outputPath);
}

function getAudioDurationSeconds(filePath) {
  const result = spawnSync("ffprobe", [
    "-v",
    "error",
    "-show_entries",
    "format=duration",
    "-of",
    "default=noprint_wrappers=1:nokey=1",
    filePath,
  ], {
    encoding: "utf8",
  });

  if (result.status !== 0) {
    return NaN;
  }

  return Number.parseFloat(String(result.stdout || "").trim());
}

function formatDuration(seconds) {
  const value = Number(seconds);
  if (!Number.isFinite(value)) {
    return "未知";
  }
  return `${value.toFixed(1).replace(/\.0$/, "")} 秒`;
}

function escapeConcatPath(filePath) {
  return path.resolve(filePath).replace(/\\/g, "/").replace(/'/g, "'\\''");
}

function describeVoiceRole(role) {
  if (!role) return "角色不存在";
  if (role.engine === "openai") {
    return `引擎：OpenAI TTS\n音色：${role.voice}\n语速：${role.speed} 倍`;
  }
  const prompt = cleanText(role.prompt) || "未设置";
  const hasAudio = cleanText(role.referenceAudioPath) ? "已绑定" : "未绑定";
  return `引擎：VoxCPM\n声音描述：${prompt}\n参考语音：${hasAudio}`;
}

export class VoxCPMVoice extends plugin {
  constructor() {
    super({
      name: "语音生成",
      event: "message",
      priority: 1135,
      configWatch: "VoxCPMVoice",
    });
  }

  get config() {
    return Setting.getConfig("VoxCPMVoice") || {};
  }

  get roles() {
    return getVoiceRoles(this.config);
  }

  get defaultRole() {
    return this.findRole(this.config.defaultRole);
  }

  get aiDefaultRole() {
    return this.findRole(this.config.aiDefaultRole);
  }

  findRole(name) {
    return findVoiceRole(this.config, name);
  }

  saveRoles(roles) {
    const currentConfig = this.config;
    return Setting.setConfig("VoxCPMVoice", {
      ...currentConfig,
      roles,
    });
  }

  upsertRole(nextRole) {
    const roleName = cleanText(nextRole.name);
    const previousRole = this.findRole(roleName);
    if (previousRole?.engine === "openai") return false;
    const previousAudioPath = cleanText(previousRole?.referenceAudioPath);
    const nextAudioPath = cleanText(nextRole.referenceAudioPath);
    const roles = this.roles.filter((role) => cleanText(role.name) !== roleName);
    roles.push({
      name: roleName,
      prompt: cleanText(nextRole.prompt),
      referenceAudioPath: nextAudioPath,
    });
    const saved = this.saveRoles(roles);

    if (
      saved &&
      previousAudioPath &&
      previousAudioPath !== nextAudioPath
    ) {
      removeRoleAudioFile(previousAudioPath);
    }

    return saved;
  }

  parseRequest(e) {
    const match = COMMAND_REG.exec(e.msg || "");
    if (!match) return null;

    const role = this.findRole(match[1] || this.config.defaultRole);
    if (!role) return null;

    const text = cleanText(match[2]);
    return { text, role, tooLong: text.length > MAX_TEXT_LENGTH };
  }

  preflightGenerateVoice(e) {
    const request = this.parseRequest(e);
    if (!request || !request.text) {
      return false;
    }

    e._voiceRequest = request;
    return {
      accepted: true,
      command: "语音生成",
      charge: !request.tooLong,
      refundOnFalse: true,
    };
  }

  generateVoice = Command(COMMAND_REG, {
    economy: {
      command: "语音生成",
      preflight: "preflightGenerateVoice",
      refundOnFalse: true,
    },
  }, async (e) => {
    const request = e._voiceRequest || this.parseRequest(e);
    if (!request || !request.text) {
      return false;
    }

    if (request.tooLong) {
      await e.reply(`文本太长了，当前上限 ${MAX_TEXT_LENGTH} 字。`, 10, false);
      return true;
    }

    try {
      await sendVoice(e, request.role, request.text);
    } catch (error) {
      logger.error(`[语音生成] 语音生成失败：${error.message}`);
      await e.reply(`语音生成失败：${error.message}`, 10, true).catch((replyError) => {
        logger.warn(`[语音生成] 发送失败提示时出错：${replyError.message}`);
      });
      return { handled: true, refund: true };
    }

    return true;
  });

  addVoiceRole = Command(ADD_ROLE_REG, async (e) => {
    const match = ADD_ROLE_REG.exec(e.msg || "");
    const roleName = cleanText(match?.[1]);
    const prompt = cleanText(match?.[2]);
    if (!roleName) {
      return false;
    }

    if (this.findRole(roleName)?.engine === "openai") {
      await e.reply(`「${roleName}」是 OpenAI TTS 角色，请在面板中编辑，或换个名字录入参考语音。`, 10, true);
      return true;
    }

    this.setContext("handleAddVoiceRole", !!e.group_id, 60, true, {
      roleName,
      prompt,
      audioParts: [],
      totalDuration: 0,
    });

    await e.reply(
      prompt
        ? `已收到「${roleName}」的声音描述。可连续发送多条语音/音频文件，发送「完成」保存；不需要参考语音发送「跳过」。`
        : `请连续发送一条或多条语音/音频文件作为「${roleName}」的固定参考音色，发送「完成」保存；发送「跳过」取消。`,
      60,
      false
    );
    return true;
  });

  handleAddVoiceRole = async (e) => {
    if (e.post_type !== "message") {
      return;
    }

    const context = this.getContext("handleAddVoiceRole", !!e.group_id);
    const data = context?.data || {};
    const roleName = cleanText(data.roleName);

    if (!roleName) {
      this.finish("handleAddVoiceRole", !!e.group_id);
      return;
    }

    const existingPrompt = cleanText(data.prompt);
    const hasExistingPrompt = Boolean(existingPrompt);
    const audioParts = Array.isArray(data.audioParts) ? data.audioParts : [];
    const totalDuration = Number(data.totalDuration) || 0;
    const incomingText = cleanText(e.msg);
    const skip = /^(跳过|无|不用|不需要|no)$/i.test(incomingText);
    const finish = /^(完成|保存|done|finish)$/i.test(incomingText);
    const prompt = existingPrompt;

    if (skip) {
      this.finish("handleAddVoiceRole", !!e.group_id);
      if (!hasExistingPrompt) {
        await e.reply(`已取消添加语音角色「${roleName}」。`, 10, true);
        return;
      }

      await this.finalizeVoiceRole(e, {
        roleName,
        prompt,
        audioParts: [],
      });
      return;
    }

    if (finish) {
      if (audioParts.length === 0 && !hasExistingPrompt) {
        this.setContext("handleAddVoiceRole", !!e.group_id, 60, true, data);
        await e.reply("还没有收到参考语音，请先发送语音/音频文件，或发送「跳过」取消。", 20, true);
        return;
      }

      this.finish("handleAddVoiceRole", !!e.group_id);
      await this.finalizeVoiceRole(e, {
        roleName,
        prompt,
        audioParts,
      });
      return;
    }

    const record = await this.getReferenceRecord(e);
    if (!record) {
      this.setContext("handleAddVoiceRole", !!e.group_id, 60, true, data);
      await e.reply("请发送语音/音频文件；可以连续发送多条，发送「完成」保存，发送「跳过」取消。", 20, true);
      return;
    }

    let part;
    try {
      part = this.prepareRoleAudioPart(roleName, record, audioParts.length + 1);
    } catch (error) {
      this.setContext("handleAddVoiceRole", !!e.group_id, 60, true, data);
      await e.reply(`参考语音处理失败：${error.message}`, 20, true);
      return;
    }

    const nextTotalDuration = totalDuration + part.duration;
    if (nextTotalDuration > MAX_REFERENCE_AUDIO_SECONDS) {
      this.finish("handleAddVoiceRole", !!e.group_id);
      await e.reply(
        `添加语音角色「${roleName}」失败：参考语音总长度 ${formatDuration(nextTotalDuration)}，超过 ${MAX_REFERENCE_AUDIO_SECONDS} 秒限制。`,
        20,
        true
      );
      return;
    }

    const nextData = {
      ...data,
      audioParts: [...audioParts, part],
      totalDuration: nextTotalDuration,
    };
    this.setContext("handleAddVoiceRole", !!e.group_id, 60, true, nextData);
    await e.reply(
      `已收到第 ${nextData.audioParts.length} 条参考语音，当前总长 ${formatDuration(nextTotalDuration)}。可继续发送，或发送「完成」保存。`,
      20,
      true
    );
  };

  async finalizeVoiceRole(e, { roleName, prompt, audioParts }) {
    let referenceAudioPath = "";
    try {
      if (audioParts.length > 0) {
        referenceAudioPath = this.mergeRoleAudioParts(roleName, audioParts);
      }
    } catch (error) {
      await e.reply(`语音角色「${roleName}」保存失败：${error.message}`, 20, true);
      return;
    }

    const saved = this.upsertRole({
      name: roleName,
      prompt,
      referenceAudioPath,
    });

    if (!saved) {
      removeRoleAudioFile(referenceAudioPath);
      await e.reply(`语音角色「${roleName}」保存失败。`, 10, true);
      return;
    }

    const audioText = referenceAudioPath
      ? `，已合并 ${audioParts.length} 条参考语音（总长 ${formatDuration(audioParts.reduce((sum, item) => sum + (Number(item.duration) || 0), 0))}）`
      : "";
    await e.reply(`语音角色「${roleName}」已保存${audioText}。`, 20, true);
  }

  listVoiceRoles = Command(LIST_ROLE_REG, async (e) => {
    const roles = this.roles;
    const botId = e.bot?.self_id || e.self_id;
    const botName = e.bot?.nickname || "Sakura";
    const defaultRoleName = cleanText(this.config.defaultRole) || "未设置";
    const aiDefaultRoleName = cleanText(this.config.aiDefaultRole) || "未设置";
    const nodes = [
      `共 ${roles.length} 个语音角色\n指定角色：角色名说 文本\n普通默认：说 文本\nAI 默认：AI 工具发送语音时使用`,
      `普通默认角色：${defaultRoleName}\n${describeVoiceRole(this.defaultRole)}`,
      `AI 默认角色：${aiDefaultRoleName}\n${describeVoiceRole(this.aiDefaultRole)}`,
      ...roles.map((role, index) => `${index + 1}. ${role.name}\n${describeVoiceRole(role)}`),
    ].map((content) => ({ user_id: botId, nickname: botName, content }));

    await e.sendForwardMsg(nodes, {
      source: "语音角色列表",
      prompt: `语音角色列表（${roles.length}）`,
      news: [{ text: `语音角色列表（${roles.length}）` }],
    });
    return true;
  });

  deleteVoiceRole = Command(DELETE_ROLE_REG, async (e) => {
    const match = DELETE_ROLE_REG.exec(e.msg || "");
    const roleName = cleanText(match?.[1]);
    if (!roleName) {
      return false;
    }

    const role = this.findRole(roleName);
    if (!role) {
      await e.reply(`语音角色「${roleName}」不存在。`, 10, true);
      return true;
    }

    const roles = this.roles.filter((item) => cleanText(item.name) !== roleName);
    const saved = this.saveRoles(roles);
    if (saved && role.referenceAudioPath) {
      removeRoleAudioFile(role.referenceAudioPath);
    }

    await e.reply(saved ? `语音角色「${roleName}」已删除。` : `语音角色「${roleName}」删除失败。`, 10, true);
    return true;
  });

  findRecordSegment(message) {
    if (!Array.isArray(message)) {
      return null;
    }

    return message.find((item) => item?.type === "record" && (item.data?.url || item.data?.file));
  }

  findFileSegment(message) {
    if (!Array.isArray(message)) {
      return null;
    }

    return message.find((item) => {
      if (item?.type !== "file") {
        return false;
      }

      const fileName = item.data?.name || item.data?.file_name || "";
      return isAudioFileName(fileName) || Boolean(item.data?.url || item.data?.file);
    });
  }

  async getReferenceRecord(e) {
    let record = this.findRecordSegment(e.message);

    if (!record && e.reply_id) {
      const replyMsg = await e.getReplyMsg();
      record = this.findRecordSegment(replyMsg?.message);
    }

    if (!record) {
      return this.getReferenceFile(e);
    }

    const source = record.data?.url || record.data?.file;
    return loadAudioSource(source);
  }

  async getReferenceFile(e) {
    let fileSeg = this.findFileSegment(e.message);

    if (!fileSeg && e.reply_id) {
      const replyMsg = await e.getReplyMsg();
      fileSeg = this.findFileSegment(replyMsg?.message);
    }

    if (!fileSeg) {
      return null;
    }

    const fileName = fileSeg.data?.name || fileSeg.data?.file_name || "reference.wav";
    const directSource = fileSeg.data?.url || fileSeg.data?.file;

    if (directSource) {
      const loaded = await loadAudioSource(directSource);
      if (loaded) {
        return {
          ...loaded,
          fileName: fileName || loaded.fileName,
          mimeType: loaded.mimeType || mimeFromFileName(fileName),
        };
      }
    }

    const fileId = fileSeg.data?.file_id;
    if (!fileId) {
      return null;
    }

    let fileMeta = null;
    try {
      const rawMeta =
        typeof e.bot?.getFile === "function"
          ? await e.bot.getFile({ file_id: fileId })
          : await e.bot?.sendRequest?.("get_file", { file_id: fileId });
      fileMeta = rawMeta?.data || rawMeta || null;
    } catch (error) {
      logger.warn(`[VoxCPMVoice] 获取群文件元信息失败: ${error.message}`);
    }

    let downloadSource = "";
    if (e.group_id) {
      const fileUrlResp = await e.bot.getGroupFileUrl({
        group_id: e.group_id,
        file_id: fileId,
      });
      downloadSource = fileUrlResp?.url || fileUrlResp?.download_url || "";
    }

    if (!downloadSource) {
      downloadSource = fileMeta?.url || fileMeta?.file || "";
    }

    if (!downloadSource) {
      return null;
    }

    const loaded = await loadAudioSource(downloadSource);
    if (!loaded) {
      return null;
    }

    const resolvedFileName =
      fileName ||
      fileMeta?.file_name ||
      fileMeta?.name ||
      fileMeta?.filename ||
      loaded.fileName;

    return {
      ...loaded,
      fileName: resolvedFileName,
      mimeType: loaded.mimeType || mimeFromFileName(resolvedFileName),
    };
  }

  prepareRoleAudioPart(roleName, audio, index) {
    ensureRoleAudioDir();
    const ext = detectAudioExt(audio.buffer, path.extname(audio.fileName || "") || ".wav");
    const random = Math.random().toString(36).slice(2, 8);
    const baseName = `${sanitizeRoleName(roleName)}_${Date.now()}_${index}_${random}`;
    const sourcePath = path.join(ROLE_AUDIO_DIR, `${baseName}_source${ext}`);
    const wavPath = path.join(ROLE_AUDIO_DIR, `${baseName}.wav`);
    fs.writeFileSync(sourcePath, audio.buffer);

    try {
      if (!convertToWav(sourcePath, wavPath)) {
        throw new Error("音频格式转换失败");
      }

      const duration = getAudioDurationSeconds(wavPath);
      if (!Number.isFinite(duration) || duration <= 0) {
        throw new Error("无法读取音频时长");
      }

      return {
        buffer: fs.readFileSync(wavPath),
        duration,
      };
    } finally {
      removeRoleAudioFile(sourcePath);
      removeRoleAudioFile(wavPath);
    }
  }

  mergeRoleAudioParts(roleName, audioParts) {
    ensureRoleAudioDir();
    if (!Array.isArray(audioParts) || audioParts.length === 0) {
      return "";
    }

    const baseName = `${sanitizeRoleName(roleName)}_${Date.now()}`;
    const outputPath = path.join(ROLE_AUDIO_DIR, `${baseName}.wav`);

    if (audioParts.length === 1) {
      fs.writeFileSync(outputPath, audioParts[0].buffer);
      return outputPath;
    }

    const partPaths = audioParts.map((part, index) => {
      const partPath = path.join(ROLE_AUDIO_DIR, `${baseName}_part${index + 1}.wav`);
      fs.writeFileSync(partPath, part.buffer);
      return partPath;
    });
    const listPath = path.join(ROLE_AUDIO_DIR, `${baseName}_concat.txt`);
    fs.writeFileSync(
      listPath,
      partPaths.map((item) => `file '${escapeConcatPath(item)}'`).join("\n"),
      "utf8"
    );

    let merged = false;
    try {
      const result = spawnSync("ffmpeg", [
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-f",
        "concat",
        "-safe",
        "0",
        "-i",
        listPath,
        "-c",
        "copy",
        outputPath,
      ], {
        encoding: "utf8",
      });

      if (result.status !== 0 || !fs.existsSync(outputPath)) {
        throw new Error("参考语音合并失败");
      }

      merged = true;
      return outputPath;
    } finally {
      if (!merged) {
        removeRoleAudioFile(outputPath);
      }
      removeRoleAudioFile(listPath);
      for (const partPath of partPaths) {
        removeRoleAudioFile(partPath);
      }
    }
  }
}
