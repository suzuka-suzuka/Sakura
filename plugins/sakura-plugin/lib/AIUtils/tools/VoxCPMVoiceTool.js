import { AbstractTool } from "./AbstractTool.js";
import Setting from "../../setting.js";
import { cleanText, findVoiceRole, MAX_TEXT_LENGTH, sendVoice } from "../../voice/voiceService.js";

export class VoxCPMVoiceTool extends AbstractTool {
  name = "SendVoice";

  parameters = {
    properties: {
      text: {
        type: "string",
        description: `要发送成语音的文本，长度不要超过 ${MAX_TEXT_LENGTH} 字。`,
      },
    },
    required: ["text"],
  };

  description = "当你想用语音消息回复、撒娇、吐槽、表达情绪或把一段话读出来时使用。";

  func = async function (opts, e) {
    const text = cleanText(opts?.text);

    if (!text) {
      return "参数错误：请提供要发送的语音文本。";
    }

    if (text.length > MAX_TEXT_LENGTH) {
      return `文本太长了，当前上限 ${MAX_TEXT_LENGTH} 字。`;
    }

    const config = Setting.getConfig("VoxCPMVoice") || {};
    const role = findVoiceRole(config, config.aiDefaultRole);
    if (!role) {
      const roleName = cleanText(config.aiDefaultRole) || "未设置";
      return `AI默认语音角色「${roleName}」不存在。`;
    }

    try {
      await sendVoice(e, role, text);
      return {
        success: true,
        message: "语音已发送。",
      };
    } catch (error) {
      logger.error(`[SendVoice] 语音发送失败：${error.message}`);
      return `语音发送失败：${error.message}`;
    }
  };
}
