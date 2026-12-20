import { logger } from "../../../../src/utils/logger.js"
import { getMessageIdentifier } from "./messageIdentifiers.js"

export function parseAtMessage(text) {
  const messageSegments = []
  const regex = /@(\d+)/g
  let lastIndex = 0
  let match

  while ((match = regex.exec(text)) !== null) {
    const atText = match[0]
    const atQQ = match[1]
    const matchIndex = match.index

    if (matchIndex > lastIndex) {
      messageSegments.push(text.substring(lastIndex, matchIndex))
    }

    messageSegments.push({ type: "at", data: { qq: atQQ } })

    lastIndex = matchIndex + atText.length
  }

  if (lastIndex < text.length) {
    messageSegments.push(text.substring(lastIndex))
  }

  if (messageSegments.length === 0 && text.length > 0) {
    return [text]
  } else if (messageSegments.length === 0 && text.length === 0) {
    return [""]
  }

  return messageSegments
}

export async function getQuoteContent(e) {
  let originalMsg = null
  let quoteText = ""

  try {
    originalMsg = await e.getReplyMsg()
  } catch (error) {
    logger.error("获取被回复的原始消息时出错:", error)
  }

  if (!originalMsg && e.message) {
    const replyPart = e.message.find(msg => msg.type === "reply")
    if (replyPart && replyPart.id) {
      try {
        originalMsg = await e.getMsg(replyPart.id)
      } catch (error) {
        logger.error("获取被回复的原始消息时出错:", error)
      }
    }
  }

  if (originalMsg && originalMsg.message) {
    const originalSenderId = originalMsg.sender?.user_id
    let originalMemberInfo
    try {
      originalMemberInfo = await e.getInfo(originalSenderId, true)
    } catch {
    }
    const originalSenderName =
      originalMemberInfo?.card || originalMemberInfo?.nickname || originalSenderId || "未知用户"
    const originalContentParts = []
    for (const msgPart of originalMsg.message) {
      if (msgPart.type === "file") {
        const fileName = msgPart.data?.name || "未命名文件"
        originalContentParts.push(`[文件:${fileName}]`)
        continue
      }

      switch (msgPart.type) {
        case "text":
          originalContentParts.push(msgPart.data?.text || "")
          break
        case "at":
          originalContentParts.push(`@${msgPart.data?.qq}`)
          break
        case "image": {
          const imageSubType = msgPart.data?.sub_type ?? msgPart.sub_type
          const isAnimated =
            msgPart.asface === true ||
            imageSubType === 1 ||
            imageSubType === "1" ||
            imageSubType === "sticker"
          originalContentParts.push(isAnimated ? `[动画表情]` : `[图片]`)
          break
        }
        case "video": {
          originalContentParts.push(`[视频]`)
          break
        }
        case "forward":
          originalContentParts.push("[聊天记录]")
          break
        case "json":
          try {
            const jsonData = JSON.parse(msgPart.data)
            if (jsonData?.meta?.detail?.resid) {
              originalContentParts.push("[聊天记录]")
            }
          } catch (e) { }
          break
      }
    }

    const fullOriginalMessage = originalContentParts.join("").trim()
    const originalMessageContent = fullOriginalMessage.replace(/\n/g, " ")

    quoteText = ` 引用了${originalSenderName}(QQ:${originalSenderId})的消息"${originalMessageContent}"`
    // seq 标签必须用 message_id：SnowLuma 等协议端的 get_msg 只认 message_id，
    // 真实 message_seq 反查会 miss（NapCat/Milky 下两者同值）
    const originalSeq = getMessageIdentifier(
      originalMsg.message_id,
      originalMsg.message_seq,
      originalMsg.seq
    )
    if (originalSeq) {
      quoteText += `(seq:${originalSeq})`
    }
  }
  return quoteText
}

