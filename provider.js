/**
 * tokenrs 模型提供商适配器（自写 LlmAdapter，不依赖 @deepseek-ai/dsh-llm-pi-ai）。
 *
 * 为什么自写：插件是 workspace 目录 + profile 里 link: 符号链接，裸导入
 * @deepseek-ai/dsh-llm-pi-ai 会 ERR_MODULE_NOT_FOUND（该包只在 app.asar 内）。
 *
 * 设计：
 * - 模型目录来自账号接口 GET /api/v1/catalog/models（JWT），带上下文长度、模态。
 * - 走 OpenAI 兼容 /v1/chat/completions（API key 作 Bearer），SSE 解析成 DSH 的 StreamChunk。
 * - 多账号轮换：按「今日已用 token 升序 + 可领取额度」排优先级，遇到 401/402/429/额度错误
 *   自动换下一个账号重试；每个账号的 key 由 store.ensureKeys() 保证存在。
 */

const PROVIDER = 'tokenrs-account'
const DISPLAY_NAME = 'tokenrs'

/** 取消息里所有文本块拼起来。 */
function textOf(message) {
  if (typeof message.content === 'string') return message.content
  return (message.content || [])
    .map((block) => (block && block.type === 'text' ? block.text : ''))
    .filter(Boolean)
    .join('\n')
}

/** DSH 消息 → OpenAI chat 消息。 */
export function toOpenAiMessages(messages) {
  const out = []
  for (const message of messages || []) {
    const role = message.role
    if (role === 'system' || role === 'developer') {
      const text = textOf(message)
      if (text) out.push({ role: 'system', content: text })
      continue
    }
    if (role === 'user') {
      const text = textOf(message)
      if (text) out.push({ role: 'user', content: text })
      continue
    }
    if (role === 'assistant') {
      const text = textOf(message)
      const toolCalls = (message.content || [])
        .filter((block) => block && block.type === 'tool-call')
        .map((block) => ({
          id: block.id,
          type: 'function',
          function: { name: block.name, arguments: block.arguments || '{}' },
        }))
      if (!text && !toolCalls.length) continue
      out.push({ role: 'assistant', content: text || null, ...(toolCalls.length ? { tool_calls: toolCalls } : {}) })
      continue
    }
    if (role === 'tool') {
      out.push({ role: 'tool', tool_call_id: message.toolCallId, content: textOf(message) })
    }
  }
  return out
}

/** 解析 SSE 流，逐行回调 data JSON。 */
async function* sseEvents(response, signal) {
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  try {
    for (;;) {
      if (signal && signal.aborted) throw Object.assign(new Error('aborted'), { code: 'ABORTED' })
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      let sep
      while ((sep = buffer.indexOf('\n\n')) >= 0) {
        const raw = buffer.slice(0, sep)
        buffer = buffer.slice(sep + 2)
        const lines = raw.split('\n')
        for (const line of lines) {
          const trimmed = line.trim()
          if (!trimmed.startsWith('data:')) continue
          const payload = trimmed.slice(5).trim()
          if (!payload || payload === '[DONE]') continue
          try {
            yield JSON.parse(payload)
          } catch {
            /* 忽略无法解析的心跳/尾块 */
          }
        }
      }
    }
  } finally {
    try {
      await reader.cancel()
    } catch {
      /* ignore */
    }
  }
}

export class TokenrsAdapter {
  constructor(store, log) {
    this.store = store
    this.log = log
    this.modelsCache = { at: 0, models: [] }
  }

  providerInfo(provider) {
    return { id: provider, name: DISPLAY_NAME }
  }

  /**
   * LlmRuntime 在注册和每次调用前都会无条件调用它（返回值可为 undefined）。
   * 少了这个方法会让 registerAdapter 直接抛错，provider 根本不会出现在模型列表里。
   */
  providerRetryPolicy() {
    return undefined
  }

  /** 模型目录（带 10 分钟缓存，账号全部失效时回退常用模型）。 */
  async loadModels(force = false) {
    if (!force && this.modelsCache.models.length && Date.now() - this.modelsCache.at < 600_000) {
      return this.modelsCache.models
    }
    let list = []
    try {
      const data = await this.store.catalog()
      list = (data || [])
        .filter((m) => !m.output_modalities || m.output_modalities.includes('text'))
        .map((m) => ({
          id: m.name,
          name: m.name,
          description: [m.vendor_display_name, m.context_window ? `${Math.round(m.context_window / 1000)}K 上下文` : '']
            .filter(Boolean)
            .join(' · '),
          inputModalities: m.input_modalities || ['text'],
          contextWindow: m.context_window,
          maxTokens: m.max_output_tokens,
        }))
    } catch (error) {
      this.log?.warn?.(`tokenrs catalog 拉取失败：${error?.message || error}`)
    }
    if (!list.length) {
      list = [{ id: 'deepseek-v4.1-flash', name: 'deepseek-v4.1-flash', inputModalities: ['text'] }]
    }
    // 每日 1 亿免费额度只覆盖 DeepSeek-V4.1-flash；目录里有时只给 -1017 之类的分支，
    // 这里显式补上这个型号，保证模型列表里能选到（实测账号 key 可直接调用）。
    if (!list.some((m) => m.id === 'deepseek-v4.1-flash')) {
      list = [
        {
          id: 'deepseek-v4.1-flash',
          name: 'deepseek-v4.1-flash',
          description: '每日 DeepSeek-V4.1-flash 免费额度（按账号领取） · 账号 API 直连',
          inputModalities: ['text'],
        },
        ...list,
      ]
    }
    this.modelsCache = { at: Date.now(), models: list }
    return list
  }

  /** 设置页勾选的模型 id 列表；null 表示全部显示 */
  enabledModelIds() {
    const ids = typeof this.store.enabledModelIds === 'function' ? this.store.enabledModelIds() : null
    return Array.isArray(ids) ? ids : null
  }

  /** 当前应对外暴露的模型（按设置页勾选过滤） */
  async visibleModels() {
    const all = await this.loadModels()
    const enabled = this.enabledModelIds()
    return enabled ? all.filter((m) => enabled.includes(m.id)) : all
  }

  async listModels(provider) {
    return (await this.visibleModels()).map((model) => ({ ...model, provider }))
  }

  async resolveModel(provider, model, signal) {
    if (signal && signal.aborted) throw Object.assign(new Error('aborted'), { code: 'ABORTED' })
    const all = await this.visibleModels()
    if (!all.length) throw Object.assign(new Error('tokenrs 没有勾选任何模型'), { code: 'NO_MODELS' })
    const found = all.find((item) => item.id === model) || all[0]
    return {
      provider,
      id: found?.id || model,
      name: found?.name || model,
      description: found?.description,
      inputModalities: found?.inputModalities || ['text'],
      context: found?.contextWindow ? { contextWindow: found.contextWindow } : undefined,
      defaultMaxTokens: found?.maxTokens,
    }
  }

  async prepareCall(provider, model, signal) {
    const resolved = await this.resolveModel(provider, model, signal)
    return {
      model: resolved,
      stream: (options) => this.stream({ ...options, model: resolved.id }),
    }
  }

  /** 一轮流式补全；多账号自动换号重试。 */
  async *stream(options) {
    const { model, messages, tools, temperature, maxTokens, signal } = options
    const body = {
      model,
      messages: toOpenAiMessages(messages),
      stream: true,
      stream_options: { include_usage: true },
    }
    if (options.system) body.messages.unshift({ role: 'system', content: options.system })
    if (tools && tools.length) {
      body.tools = tools.map((tool) => ({
        type: 'function',
        function: { name: tool.name, description: tool.description, parameters: tool.inputSchema ?? tool.parameters },
      }))
    }
    if (typeof temperature === 'number') body.temperature = temperature
    if (typeof maxTokens === 'number') body.max_tokens = maxTokens

    const candidates = await this.store.adapterCandidates()
    if (!candidates.length) {
      throw Object.assign(new Error('tokenrs：没有可用账号，请先在「设置 → 插件 → tokenrs 用量」添加账号'), {
        code: 'AUTH',
      })
    }

    let lastError = null
    for (const candidate of candidates) {
      if (signal && signal.aborted) throw Object.assign(new Error('aborted'), { code: 'ABORTED' })
      let emitted = false
      try {
        for await (const chunk of this.streamWith(candidate, body, signal)) {
          if (chunk.type === 'text-delta' || chunk.type === 'reasoning-delta' || chunk.type === 'tool-call-delta') {
            emitted = true
          }
          yield chunk
        }
        return
      } catch (error) {
        if (error?.code === 'ABORTED') throw error
        // 已经吐过内容就不能重试，否则前端会看到重复文本；直接报错。
        if (emitted || !error?.retryable) throw error
        lastError = error
        this.log?.warn?.(`tokenrs 账号 ${candidate.username || candidate.accountId} 失败（${error.message}），换下一个账号`)
        this.store.markAccountIssue(candidate.accountId, error.message)
      }
    }
    throw lastError || Object.assign(new Error('tokenrs：所有账号都失败了'), { code: 'UPSTREAM' })
  }

  async *streamWith(candidate, body, signal) {
    const url = `${this.store.baseUrl()}/v1/chat/completions`
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'text/event-stream',
        authorization: `Bearer ${candidate.key}`,
        'user-agent': `dsh-tokenrs/1.0 (${candidate.username || candidate.accountId})`,
      },
      body: JSON.stringify(body),
      signal,
    })
    if (!response.ok) {
      const detail = await response.text().catch(() => '')
      // tokenrs 前面挂的是 openresty：超时/上游挂掉时返回的是整段 HTML，直接塞给前端很难看，
      // 这里只留一句人话（401/402/429 保留原文，方便判断是哪种额度问题）。
      const gateway = response.status >= 500 && response.status <= 504
      const text = gateway
        ? `tokenrs 网关超时/上游不可用（HTTP ${response.status}，openresty）`
        : `tokenrs HTTP ${response.status}: ${detail.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 240)}`
      const error = Object.assign(new Error(text), {
        code: response.status === 401 ? 'AUTH' : response.status === 429 ? 'RATE_LIMIT' : 'UPSTREAM',
        status: response.status,
        // 401/402/429 或响应体里出现额度/限流字样 → 换号重试；
        // 500~504 是网关/上游临时故障（还没吐过内容），换号也值得试一次。
        retryable:
          response.status === 401 ||
          response.status === 402 ||
          response.status === 408 ||
          response.status === 429 ||
          gateway ||
          /quota|limit|exceeded|insufficient|balance|timeout|timed out/i.test(detail),
      })
      throw error
    }

    let nextIndex = 0
    const started = new Map() // index → { type, text, toolCall }
    let toolCalls = 0
    let finishReason = 'stop'
    let usage = null

    for await (const event of sseEvents(response, signal)) {
      if (event.usage) {
        usage = {
          inputTokens: event.usage.prompt_tokens - (event.usage.prompt_tokens_details?.cached_tokens || 0),
          outputTokens: event.usage.completion_tokens || 0,
          totalTokens: event.usage.total_tokens,
          cacheReadTokens: event.usage.prompt_tokens_details?.cached_tokens || 0,
        }
      }
      const choice = event.choices?.[0]
      if (!choice) continue
      const delta = choice.delta || {}
      if (delta.reasoning_content) {
        let index = this.findIndex(started, 'reasoning')
        if (index === undefined) {
          index = nextIndex++
          started.set(index, { type: 'reasoning', index, text: '' })
          yield { type: 'block-start', index, blockType: 'reasoning' }
        }
        started.get(index).text += delta.reasoning_content
        yield { type: 'reasoning-delta', index, text: delta.reasoning_content }
      }
      if (typeof delta.content === 'string' && delta.content) {
        let index = this.findIndex(started, 'text')
        if (index === undefined) {
          index = nextIndex++
          started.set(index, { type: 'text', index, text: '' })
          yield { type: 'block-start', index, blockType: 'text' }
        }
        started.get(index).text += delta.content
        yield { type: 'text-delta', index, text: delta.content }
      }
      for (const call of delta.tool_calls || []) {
        const key = `tool:${call.index ?? toolCalls++}`
        let entry = started.get(key)
        if (!entry) {
          entry = {
            type: 'tool-call',
            index: nextIndex++,
            call: { id: call.id || `call_${randomId()}`, name: '', arguments: '' },
          }
          started.set(key, entry)
          yield { type: 'block-start', index: entry.index, blockType: 'tool-call' }
        }
        if (call.function?.name) entry.call.name += call.function.name
        if (call.function?.arguments) entry.call.arguments += call.function.arguments
        yield {
          type: 'tool-call-delta',
          index: entry.index,
          id: entry.call.id,
          name: call.function?.name || entry.call.name,
          argumentsDelta: call.function?.arguments || '',
        }
      }
      if (choice.finish_reason) finishReason = choice.finish_reason
    }

    // 收尾：按 index 顺序补 block-end
    const entries = [...started.values()].sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
    for (const entry of entries) {
      if (entry.type === 'text') {
        yield { type: 'block-end', index: entry.index, block: { type: 'text', text: entry.text } }
      } else if (entry.type === 'reasoning') {
        yield { type: 'block-end', index: entry.index, block: { type: 'reasoning', text: entry.text } }
      } else if (entry.type === 'tool-call') {
        yield {
          type: 'block-end',
          index: entry.index,
          block: { type: 'tool-call', id: entry.call.id, name: entry.call.name, arguments: entry.call.arguments || '{}' },
        }
      }
    }
    if (usage) yield { type: 'usage', usage }
    yield {
      type: 'finish',
      reason:
        finishReason === 'tool_calls'
          ? { kind: 'tool-calls' }
          : finishReason === 'length'
            ? { kind: 'max-tokens' }
            : { kind: 'stop' },
    }
  }

  findIndex(started, type) {
    for (const [key, entry] of started) {
      if (entry.type === type) return entry.index
      void key
    }
    return undefined
  }
}

function randomId() {
  return Math.random().toString(36).slice(2, 10)
}

export function createAdapter(store, log) {
  return new TokenrsAdapter(store, log)
}

export { PROVIDER, DISPLAY_NAME }
