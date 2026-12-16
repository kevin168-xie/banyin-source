/*!
 * @name 半音专属聚合音源
 * @version 1.1.2
 * @description 酷我 / 网易云完整音频取址：多上游回退 + 试听片段拦截；仅供个人学习研究使用
 * @author kevin
 * @homepage https://github.com/kevin168-xie/banyin-source
 */
const { EVENT_NAMES, request, on, send } = globalThis.lx

/* ------------------------------------------------------------------- 设计说明
 * 「只能播几秒」的根因：部分免登录接口只返回 15~30 秒的试听片段（约 180KB / 480KB），
 * 而播放器拿到 200 就当成功，播到片段末尾自然断掉。
 *
 * 本版用两道防线解决：
 *   1. 上游池：每个平台配置多条真实可用的完整音频通道，前面失败自动落到后面。
 *   2. 长度闸门：取到地址后先发 1 次 Range: bytes=0-1 探测，
 *      从 Content-Range 里读「总字节数」；已知小于阈值 = 试听片段 → 直接丢弃换下一条。
 *      探测只拉 2 字节，不会因为音频有 8MB 而变慢。
 *
 * 两种上游形态：
 *   kind: 'json' —— 请求返回 JSON/文本，里面含直链，取出来播放
 *   kind: 'raw'  —— 该地址本身就是音频（可能 302 到 CDN），直接交给播放器
 */
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36'

/** 低于这个字节数基本就是试听片段（完整歌曲最短也有 2~3MB） */
const MIN_FULL_BYTES = 900 * 1024

const UPSTREAM = {
  kw: [
    // 海棠 JSON：返回 car-*.kuwo.cn 的完整直链（实测 6m14s / 5.97MB，约 300ms）
    {
      name: 'kw-haitangw',
      kind: 'json',
      url: (id) => `https://musicapi.haitangw.net/music/kw.php?type=json&id=${encodeURIComponent(id)}&level=standard`
    },
    // 念念不忘 JSON：同源 kuwo 直链，第二保险
    {
      name: 'kw-nxinxz',
      kind: 'json',
      url: (id) => `http://music.nxinxz.com/kw.php?type=json&id=${encodeURIComponent(id)}&level=standard`
    },
    // 海棠直出：302 到 CDN，交给播放器跟随
    {
      name: 'kw-haitangw-raw',
      kind: 'raw',
      url: (id) => `https://musicapi.haitangw.net/music/kw.php?type=mp3&id=${encodeURIComponent(id)}&level=standard`
    }
  ],
  wy: [
    // 七七叶 meting：约 950ms 返回，302 到 music.126.net 完整文件（实测 8.8MB / 9m10s）
    {
      name: 'wy-qijieya',
      kind: 'raw',
      url: (id) => `https://api.qijieya.cn/meting/?type=url&id=${encodeURIComponent(id)}&server=netease`
    },
    // GD Studio：慢（10~14s）但覆盖率高，作为兜底
    {
      name: 'wy-gd320',
      kind: 'json',
      url: (id) => `https://music-api.gdstudio.xyz/api.php?types=url&source=netease&id=${encodeURIComponent(id)}&br=320`
    },
    // 175 直出：偶发返回试听片段，靠长度闸门筛掉
    {
      name: 'wy-175',
      kind: 'raw',
      url: (id) => `http://175.27.166.236/wy1/wy.php?type=mp3&id=${encodeURIComponent(id)}&level=standard`
    }
  ]
}

/* ------------------------------------------------------------------- 基础工具 */

const isHttpUrl = (url) => typeof url === 'string' && /^https?:\/\//i.test(url.trim())

/**
 * 取歌曲 id：兼容 kw 的 rid/musicrid 与 wy 的 id。
 * 酷我在旧播放列表/第三方搜索结果里常带 `MUSIC_` 前缀（如 MUSIC_1131986），
 * 而上游接口只认纯数字 rid，这里统一剥掉，避免「请输入歌曲id」。
 */
const songId = (musicInfo, source) => {
  const info = musicInfo || {}
  let mid = String(info.songmid ?? info.hash ?? info.rid ?? info.musicrid ?? info.id ?? '').trim()
  if (!mid) throw new Error('缺少歌曲 id')
  if (source === 'kw') mid = mid.replace(/^MUSIC_/i, '')
  return mid
}

/** 从 JSON / 纯文本里挖直链（不同聚合站的字段位置五花八门，逐个兜底） */
function pickUrl(body) {
  const text = String(body == null ? '' : body).trim()
  if (!text) return ''
  if (isHttpUrl(text)) return text
  try {
    const data = JSON.parse(text)
    const candidates = [
      data.url,
      data.data && data.data.url,
      data.data && data.data[0] && data.data[0].url,
      data.data && data.data.link,
      data.data && data.data.musicUrl,
      data.data && data.data.items && data.data.items[0] && data.data.items[0].url,
      data.link,
      data.musicUrl,
      data.songurl,
      data.data && data.data.songurl
    ]
    for (const item of candidates) if (isHttpUrl(item)) return item.trim()
  } catch {
    /* 不是 JSON，忽略 */
  }
  return ''
}

const httpGet = (url, timeout = 12000) =>
  request(url, { method: 'GET', timeout, headers: { 'User-Agent': UA } }).then((resp) => {
    if (resp.statusCode >= 400) throw new Error(`HTTP ${resp.statusCode}`)
    return resp
  })

/**
 * 长度探针：只拉 2 字节，靠 Content-Range 拿到音频总长度。
 * 302 会由沙箱自动跟随，因此对 'raw' 型上游同样有效。
 * 返回 { status, total, contentLength }：
 *   total = 音频总字节数（0 表示上游没给出）
 *   status/响应体为空的 200 说明这条通道其实没内容，需要换上游
 */
async function probeAudio(url) {
  try {
    const resp = await request(url, {
      method: 'GET',
      timeout: 10000,
      headers: { 'User-Agent': UA, Range: 'bytes=0-1' }
    })
    const headers = resp.headers || {}
    const range = String(headers['content-range'] || headers['Content-Range'] || '')
    const matched = range.match(/\/(\d+)\s*$/)
    let total = matched ? Number(matched[1]) : 0
    const contentLength = Number(headers['content-length'] || headers['Content-Length'] || 0)
    if (!total && contentLength > 0) total = contentLength
    return { status: Number(resp.statusCode) || 0, total, contentLength }
  } catch {
    return { status: 0, total: 0, contentLength: 0 }
  }
}

/* ------------------------------------------------------------------- 取址主流程 */

async function resolveUpstream(upstream, id) {
  if (upstream.kind === 'raw') {
    // 地址本身就是音频，不需要解析；但先确认它能出数据且够长
    return upstream.url(id)
  }
  const resp = await httpGet(upstream.url(id), 13000)
  const direct = pickUrl(resp.body)
  if (!isHttpUrl(direct)) throw new Error('未解析出直链')
  return direct
}

async function getUrl(source, musicInfo) {
  const list = UPSTREAM[source]
  if (!list) throw new Error(`暂不支持平台 ${source}`)
  const id = songId(musicInfo, source)
  const failures = []

  for (const upstream of list) {
    try {
      const direct = await resolveUpstream(upstream, id)
      // 探测总长度（顺带完成一次 GET，等于给地址做可用性体检）
      const probe = await probeAudio(direct)
      const isRaw = upstream.kind === 'raw'
      const hasBody = probe.contentLength > 0 || probe.status === 200 || probe.status === 206

      // 明确测到偏短 → 试听片段
      if (probe.total > 0 && probe.total < MIN_FULL_BYTES) {
        failures.push(`${upstream.name}: 仅 ${Math.round(probe.total / 1024)}KB（试听片段）`)
        continue
      }
      // raw 型地址本身就是音频：但凡探测不到长度或拿不到内容，说明这条路是空的（如空 body 的 200）
      if (isRaw && (probe.total === 0 || !hasBody)) {
        failures.push(`${upstream.name}: 探测不到音频长度（status=${probe.status}）`)
        continue
      }
      // json 型直链允许测不到长度，避免误杀
      return direct
    } catch (err) {
      failures.push(`${upstream.name}: ${(err && err.message) || String(err)}`)
    }
  }

  throw new Error(`全部上游失败 —— ${failures.join(' | ')}`)
}

/* --------------------------------------------------------------- 能力声明与分发 */

on(EVENT_NAMES.request, async ({ action, source, info }) => {
  if (action !== 'musicUrl') throw new Error('暂不支持该操作')
  return getUrl(source, info && info.musicInfo)
})

send(EVENT_NAMES.inited, {
  openDevTools: false,
  sources: {
    kw: {
      name: '酷我音乐',
      type: 'music',
      actions: ['musicUrl'],
      qualitys: ['128k'],
      defaultQuality: '128k'
    },
    wy: {
      name: '网易云音乐',
      type: 'music',
      actions: ['musicUrl'],
      qualitys: ['128k', '320k', 'flac'],
      defaultQuality: '320k'
    }
  }
})
