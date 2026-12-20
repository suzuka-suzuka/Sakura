import Setting from "../setting.js"
import { isMdText, smartReplyMsg } from "../utils.js"
import { parseAtMessage } from "./messaging.js"

/** 一批回复最多拆成几条消息，多出来的行并进最后一条 */
const MAX_SPLIT_MESSAGES = 3

/** 开启分条发送时拼进提示词，让 AI 自己用换行决定分几条 */
export const SPLIT_MESSAGE_PROMPT =
  `发消息的格式：想分几条发就换行，一行就是一条消息；一句话能说完就别换行，最多 ${MAX_SPLIT_MESSAGES} 行。`

// 每个群收到的别人消息总数。只在一轮回复之内做差比较，放内存就够，重启清零无影响
const groupMessageCounts = new Map()
// 触发消息到达时所在群的计数，用来算"触发之后又来了几条"
const eventOrdinals = new WeakMap()

function getGroupKey(e) {
  return e?.group_id ? `${e.self_id}:${e.group_id}` : null
}

/** 由群消息记录处理器（最先执行）对每条群消息调用一次；bot 自己发的不算 */
export function noteGroupMessage(e) {
  const key = getGroupKey(e)
  if (!key || String(e.user_id) === String(e.self_id)) return
  const count = (groupMessageCounts.get(key) || 0) + 1
  groupMessageCounts.set(key, count)
  eventOrdinals.set(e, count)
}

/**
 * 决定 AI 的每批回复要不要引用触发消息：
 * 自触发（或本轮上一次发送）以来群里别人又发了 ≥ quoteAfterMessages 条，就引用，免得看不出在回哪条
 */
export function createReplyQuoteTracker(e) {
  const key = getGroupKey(e)
  const threshold = Number(Setting.getConfig("AI", { selfId: e?.self_id })?.quoteAfterMessages ?? 1)
  let mark = eventOrdinals.get(e) ?? groupMessageCounts.get(key) ?? 0

  return {
    /** 即将发出一批消息时调用一次，返回这批的第一条是否引用 */
    nextBatch() {
      if (!key || !(threshold > 0)) return false
      const current = groupMessageCounts.get(key) || 0
      const quote = current - mark >= threshold
      mark = current
      return quote
    },
  }
}

/** 按换行拆成几条，超过上限时把剩下的行并进最后一条 */
export function splitReplyLines(text, maxMessages = MAX_SPLIT_MESSAGES) {
  const lines = String(text).split(/\n+/).map((line) => line.trim()).filter(Boolean)
  if (lines.length <= maxMessages) return lines
  return [...lines.slice(0, maxMessages - 1), lines.slice(maxMessages - 1).join("\n")]
}

/**
 * 发送 AI 的一批回复（中间文本或最终回复）
 * - split：按换行分条发；Markdown 不拆
 * - 是否引用由 tracker 决定，只引用这批的第一条
 */
export async function sendAIReply(e, text, { tracker = null, split = false, recall = 0 } = {}) {
  // 与 smartReplyMsg 的清理保持一致：清理后为空就不发，也不消耗这次引用判断
  if (!text || !text.replace(/<draw>[\s\S]*?<\/draw>/gi, "").trim()) return

  const quote = tracker?.nextBatch() ?? false
  return await smartReplyMsg(e, text, {
    quote,
    textReplyFn: async (t) => {
      const messages = split && !isMdText(t) ? splitReplyLines(t) : [t]
      for (let i = 0; i < messages.length; i++) {
        await e.reply(parseAtMessage(messages[i]), recall, quote && i === 0)
      }
    },
  })
}
