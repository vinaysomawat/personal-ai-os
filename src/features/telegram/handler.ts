import { createServiceClient } from '@/lib/supabase/service'
import { sendMessage, sendHtmlMessage, sendQuizPoll, answerCallbackQuery, editMessageReplyMarkup } from '@/lib/telegram/send'
import { askAIWithMeta } from '@/lib/ai-gateway'
import { transcribeVoice } from '@/lib/telegram/transcribe'
import { downloadTelegramFile } from '@/lib/telegram/download'
import { isUndoableTable, UNDO_LABEL } from '@/lib/telegram/buttons'
import type { TelegramUpdate, InlineButton, ModuleReply } from '@/lib/telegram/types'
import type { ButtonIO, QuizChat } from './quiz'
import type { ImageInput } from '@/lib/anthropic'
import { todayIST, istMidnightUtc } from '@/lib/date'

import * as planner   from './modules/planner'
import * as finance   from './modules/finance'
import * as health    from './modules/health'
import * as astrology from './modules/astrology'

const MODULES = { planner, finance, health, astrology } as const
type ModuleName = keyof typeof MODULES

const MODULE_TOKENS: Record<ModuleName, string | undefined> = {
  planner:   process.env.TELEGRAM_BOT_TOKEN_PLANNER,
  finance:   process.env.TELEGRAM_BOT_TOKEN_FINANCE,
  health:    process.env.TELEGRAM_BOT_TOKEN_HEALTH,
  astrology: process.env.TELEGRAM_BOT_TOKEN_ASTROLOGY,
}

export function isValidModule(m: string): m is ModuleName {
  return m in MODULES
}

// Safety ceiling against a runaway loop or accidental spam — not a tight budget.
// Generous normal daily use is well under this; override via env if needed.
const DAILY_AI_CALL_CAP = Number(process.env.TELEGRAM_DAILY_AI_CAP ?? 300)

async function todaysCallCount(db: ReturnType<typeof createServiceClient>): Promise<number> {
  const todayStart = istMidnightUtc()
  const { count } = await db
    .from('telegram_logs')
    .select('id', { count: 'exact', head: true })
    .gte('created_at', todayStart)
  return count ?? 0
}

// A message can describe several distinct instructions at once (especially
// voice notes — "workout 45 min, drank 2L, finished chapter 3"). The model
// returns a JSON array in that case, a single object otherwise. Detect which
// by checking whichever bracket — { or [ — appears first in the response,
// rather than just regex-matching "[...]" (which would misfire on a single
// object that merely contains an array-valued field, e.g. {"stack":["a","b"]}).
function extractActions(raw: string): Record<string, unknown>[] {
  const idx = raw.search(/[{[]/)
  if (idx === -1) return []
  const rest = raw.slice(idx)

  if (raw[idx] === '[') {
    const match = rest.match(/\[[\s\S]*\]/)
    if (!match) return []
    try {
      const parsed = JSON.parse(match[0])
      return Array.isArray(parsed) ? parsed : []
    } catch {
      return []
    }
  }

  const match = rest.match(/\{[\s\S]*\}/)
  if (!match) return []
  try {
    return [JSON.parse(match[0])]
  } catch {
    return []
  }
}

// The chat-sending side of a module's IO (quiz questions, polls, replies).
function chatIO(token: string, chatId: number): QuizChat {
  return {
    send: async r => sendMessage(token, chatId, typeof r === 'string' ? r : r.text, typeof r === 'string' ? undefined : { buttons: r.buttons }),
    sendHtml: async (html, buttons) => sendHtmlMessage(token, chatId, html, { buttons }),
    sendPoll: async p => {
      const sent = await sendQuizPoll(token, {
        chat_id: chatId, type: 'quiz', is_anonymous: false,
        question: p.question, options: p.options.map(text => ({ text })),
        correct_option_id: p.correctIndex, explanation: p.explanation,
      })
      return sent ? { pollId: sent.poll.id, messageId: sent.message_id } : null
    },
  }
}

// A tap on a quiz poll option. A poll_answer carries no chat, only the user —
// in a private chat the user id is the chat id, so that's the gate and the
// reply target.
async function handlePollAnswer(moduleName: ModuleName, update: TelegramUpdate): Promise<void> {
  const pa = update.poll_answer!
  const chatId = pa.user?.id
  const allowedId = process.env.TELEGRAM_ALLOWED_CHAT_ID
  if (!chatId || (allowedId && String(chatId) !== allowedId)) return
  const token = MODULE_TOKENS[moduleName]
  const userId = process.env.SUPABASE_USER_ID
  const mod = MODULES[moduleName] as { handlePollAnswer?: (p: string, o: number[], db: ReturnType<typeof createServiceClient>, u: string, chat: QuizChat) => Promise<void> }
  if (!token || !userId || !mod.handlePollAnswer) return
  const chat = chatIO(token, chatId)
  try {
    await mod.handlePollAnswer(pa.poll_id, pa.option_ids, createServiceClient(), userId, chat)
  } catch (err) {
    await chat.send(`❌ Quiz error: ${err instanceof Error ? err.message : 'Unknown error'}`)
  }
}

// Handles inline-keyboard button presses (e.g. "↩️ Undo" on a logged entry).
// Bypasses AI classification entirely — the callback_data already encodes
// exactly what to do.
async function handleCallbackQuery(moduleName: ModuleName, update: TelegramUpdate): Promise<void> {
  const cq = update.callback_query!
  const chatId = cq.message?.chat.id
  const allowedId = process.env.TELEGRAM_ALLOWED_CHAT_ID
  if (!chatId || (allowedId && String(chatId) !== allowedId)) return

  const token = MODULE_TOKENS[moduleName]
  if (!token) return

  const data = cq.data ?? ''
  if (data.startsWith('undo:')) {
    const [, table, id] = data.split(':')
    if (isUndoableTable(table) && id) {
      const db = createServiceClient()
      // food_log goes through the shared helper, which also subtracts the
      // entry back out of that day's health_metrics calories/protein total.
      let row: Record<string, unknown> | null
      if (table === 'food_log') {
        const { removeFoodLogEntry } = await import('@/features/health/food-log')
        row = await removeFoodLogEntry(db, id)
      } else {
        const { data } = await db.from(table).select('*').eq('id', id).maybeSingle()
        await db.from(table).delete().eq('id', id)
        row = data
      }
      const label = row ? UNDO_LABEL[table](row) : null
      await answerCallbackQuery(token, cq.id, label ? `🗑️ Undone: ${label}` : '🗑️ Undone')
      if (cq.message) await editMessageReplyMarkup(token, chatId, cq.message.message_id)
    } else {
      await answerCallbackQuery(token, cq.id)
    }
  } else {
    // Module-owned buttons (Daily bot: quiz:...). The module drives the
    // Telegram side effects through `io` so it can ack before slow work.
    const mod = MODULES[moduleName] as { handleCallback?: (d: string, db: ReturnType<typeof createServiceClient>, u: string, io: ButtonIO) => Promise<boolean> }
    const userId = process.env.SUPABASE_USER_ID
    let acked = false
    const io: ButtonIO = {
      ...chatIO(token, chatId),
      ack: async toast => { if (acked) return; acked = true; await answerCallbackQuery(token, cq.id, toast) },
      clearButtons: async () => { if (cq.message) await editMessageReplyMarkup(token, chatId, cq.message.message_id) },
    }
    try {
      if (mod.handleCallback && userId) await mod.handleCallback(data, createServiceClient(), userId, io)
    } catch (err) {
      await io.ack('❌ Something went wrong')
      await io.send(`❌ Error: ${err instanceof Error ? err.message : 'Unknown error'}`)
    }
    // Every callback query must be answered, or the button spins until timeout.
    await io.ack()
  }
}

export async function handleUpdate(moduleName: ModuleName, update: TelegramUpdate): Promise<void> {
  if (update.callback_query) {
    await handleCallbackQuery(moduleName, update)
    return
  }
  if (update.poll_answer) {
    await handlePollAnswer(moduleName, update)
    return
  }

  const msg = update.message
  if (!msg?.text && !msg?.voice && !msg?.photo?.length) return

  const chatId = msg.chat.id
  const allowedId = process.env.TELEGRAM_ALLOWED_CHAT_ID
  if (allowedId && String(chatId) !== allowedId) return

  const token = MODULE_TOKENS[moduleName]
  if (!token) return

  const userId = process.env.SUPABASE_USER_ID
  if (!userId) {
    await sendMessage(token, chatId, '❌ SUPABASE_USER_ID not configured.')
    return
  }

  const mod = MODULES[moduleName]
  const db = createServiceClient()

  // Explicit text capture runs before pending drills. Never put note text in
  // telegram_logs or pass it to an AI intent classifier.
  if (moduleName === 'planner' && msg.text && /^\/grownote(?:\s|$)/i.test(msg.text)) {
    if (!allowedId) { await sendMessage(token, chatId, 'Growth capture requires an allowed chat ID.'); return }
    const { captureTelegramNote } = await import('@/features/growth/telegram')
    const result = await captureTelegramNote(db, userId, msg.text.replace(/^\/grownote\s*/i, ''))
    if (result !== null) { await sendMessage(token, chatId, result); return }
  }

  // Transcribe voice, or download the photo, if needed
  let text: string
  let image: ImageInput | undefined
  if (msg.voice) {
    try {
      await sendMessage(token, chatId, '🎙️ Transcribing...')
      text = await transcribeVoice(token, msg.voice.file_id)
      if (!text) {
        await sendMessage(token, chatId, '❌ Could not understand the voice message.')
        return
      }
    } catch {
      await sendMessage(token, chatId, '❌ Voice transcription failed. Please check GROQ_API_KEY.')
      return
    }
  } else if (msg.photo?.length) {
    const visionPrompt = (mod as { VISION_PROMPT?: string }).VISION_PROMPT
    if (!visionPrompt) {
      await sendMessage(token, chatId, "📷 This bot can't process photos yet — try the Finance bot for receipts or the Health bot for meals.")
      return
    }
    try {
      const largest = msg.photo[msg.photo.length - 1]
      image = await downloadTelegramFile(token, largest.file_id)
    } catch {
      await sendMessage(token, chatId, '❌ Could not download the photo.')
      return
    }
    text = msg.caption?.trim() || '(photo)'
  } else {
    text = msg.text!.trim()
  }

  // Slash commands (Daily bot: /quiz) — deterministic, so they run before the
  // AI cap and preIntercept (a pending drill would otherwise eat "/quiz" as
  // its answer).
  const handleCommand = (mod as { handleCommand?: (t: string) => Promise<ModuleReply | null> }).handleCommand
  if (handleCommand && msg.text && text.startsWith('/')) {
    const reply = await handleCommand(text)
    if (reply) {
      await sendMessage(token, chatId, typeof reply === 'string' ? reply : reply.text, typeof reply === 'string' ? undefined : { buttons: reply.buttons })
      try {
        await db.from('telegram_logs').insert({ module: moduleName, telegram_chat_id: chatId, message: text, action_taken: { action: 'command' }, response: typeof reply === 'string' ? reply : reply.text })
      } catch {
        // Non-fatal: log failure shouldn't affect user
      }
      return
    }
  }

  if ((await todaysCallCount(db)) >= DAILY_AI_CALL_CAP) {
    const reply = `⏸️ Daily AI quota reached (${DAILY_AI_CALL_CAP} calls) — resets at midnight UTC. This message wasn't processed to avoid runaway spend.`
    await sendMessage(token, chatId, reply)
    try {
      await db.from('telegram_logs').insert({
        module: moduleName,
        telegram_chat_id: chatId,
        message: text,
        action_taken: { action: 'quota_exceeded' },
        response: reply,
      })
    } catch {
      // Non-fatal: log failure shouldn't affect user
    }
    return
  }

  // Module-level pre-intent hook (Daily bot: an answer to a pending voice drill).
  const preIntercept = (mod as { preIntercept?: (t: string, db: ReturnType<typeof createServiceClient>, u: string, spoken: boolean) => Promise<string | null> }).preIntercept
  if (preIntercept && !image) {
    let reply: string | null = null
    try {
      reply = await preIntercept(text, db, userId, !!msg.voice)
    } catch (err) {
      reply = `❌ Error: ${err instanceof Error ? err.message : 'Unknown error'}`
    }
    if (reply) {
      await sendMessage(token, chatId, reply)
      try {
        await db.from('telegram_logs').insert({ module: moduleName, telegram_chat_id: chatId, message: text, action_taken: { action: 'pre_intercept' }, response: reply })
      } catch {
        // Non-fatal: log failure shouldn't affect user
      }
      return
    }
  }

  let actions: Record<string, unknown>[] = [{ action: 'help' }]
  let budgetExhausted = false
  let budgetScope: 'daily' | 'monthly' | undefined

  try {
    const todayStr = todayIST()
    const dateInstruction = `\n\nToday's actual date is ${todayStr} (YYYY-MM-DD). Always use this for "today", "now", or any relative date/default date — never guess or use a date from your training data.`
    const result = image
      ? await askAIWithMeta('telegram_vision', text, `${(mod as { VISION_PROMPT?: string }).VISION_PROMPT}${dateInstruction}`, { userId, image })
      : await askAIWithMeta('telegram_intent', text, `${mod.SYSTEM_PROMPT}${dateInstruction}\n\nIf the message describes multiple distinct instructions (e.g. "workout 45 min, drank 2L, finished chapter 3"), return a JSON array of action objects instead of a single object — one per instruction, each in the exact shape defined above.`, { userId })
    budgetExhausted = result.budgetExhausted ?? false
    budgetScope = result.budgetScope
    const parsed = extractActions(result.text)
    if (parsed.length > 0) actions = parsed
  } catch {
    actions = [{ action: 'help' }]
  }

  // Distinguish "AI budget is exhausted for today" from "I didn't understand
  // that" — both used to fall back to the same {"action":"help"} shape,
  // which made a budget cutoff look identical to a bot bug. The monthly
  // ceiling resets on the 1st, not tonight, so it needs its own wording —
  // otherwise a monthly cutoff would falsely promise the bot is back by
  // midnight.
  if (budgetExhausted) {
    const reply = budgetScope === 'monthly'
      ? `⏸️ AI budget for this month is used up — resets on the 1st. This message wasn't processed.`
      : `⏸️ AI budget for today is used up — resets at midnight IST. This message wasn't processed.`
    await sendMessage(token, chatId, reply)
    try {
      await db.from('telegram_logs').insert({
        module: moduleName,
        telegram_chat_id: chatId,
        message: text,
        action_taken: { action: 'budget_exhausted', scope: budgetScope ?? 'daily' },
        response: reply,
      })
    } catch {
      // Non-fatal: log failure shouldn't affect user
    }
    return
  }

  const replyParts: string[] = []
  let replyButtons: InlineButton[][] | undefined

  for (const action of actions) {
    let reply: Awaited<ReturnType<typeof mod.execute>>
    try {
      reply = await mod.execute(action, db, userId)
    } catch (err) {
      reply = `❌ Error: ${err instanceof Error ? err.message : 'Unknown error'}`
    }
    if (typeof reply === 'string') {
      replyParts.push(reply)
    } else {
      replyParts.push(reply.text)
      if (reply.buttons) replyButtons = reply.buttons
    }
  }

  const replyText = replyParts.join('\n\n')
  await sendMessage(token, chatId, replyText, { buttons: replyButtons })

  // Log every instruction
  try {
    await db.from('telegram_logs').insert({
      module: moduleName,
      telegram_chat_id: chatId,
      message: text,
      action_taken: actions.length === 1 ? actions[0] : actions,
      response: replyText,
    })
  } catch {
    // Non-fatal: log failure shouldn't affect user
  }
}
