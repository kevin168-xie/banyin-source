/*!
 * @name 半音专属聚合音源
 * @version 1.0.0
 * @description 酷我官方接口 + 网易云 GD 聚合，多级回退；仅供个人学习研究使用
 * @author kevin
 * @homepage https://github.com/kevin168-xie/banyin-source
 */
const { EVENT_NAMES, request, on, send } = globalThis.lx

/* ---------------------------------------------------------------- 上游配置
 * kw：酷我官方 convert_url 免登录接口（128k mp3），实测稳定、无鉴权
 * wy：GD Studio 公开聚合（br=128/192/320/740/999，999 为无损），失败再降档重试
 */
const KW_URL = (rid, fmt) =>
  `http://antiserver.kuwo.cn/anti.s?type=convert_url&rid=${encodeURIComponent(rid)}&format=${fmt}&response=url`
const GD_URL = (id, br) =>
  `https://music-api.gdstudio.xyz/api.php?types=url&source=netease&id=${encodeURIComponent(id)}&br=${br}`
const GD_BR = ['320', '192', '128', '999', '740']

const httpGet = (url, timeout = 10000) =>
  request(url, { method: 'GET', timeout, headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' } }).then(
    (resp) => {
      if (resp.statusCode >= 400) throw new Error(`上游返回 HTTP ${resp.statusCode}`)
      return resp.body
    }
  )

const isHttpUrl = (url) => typeof url === 'string' && /^https?:\/\//i.test(url.trim())

/* 各平台歌曲 id：兼容洛雪字段差异（kw 用 rid，wy 用数字 id） */
const songId = (musicInfo) => {
  const mid = String(musicInfo.songmid ?? musicInfo.hash ?? musicInfo.id ?? '').trim()
  if (!mid) throw new Error('缺少歌曲 id')
  return mid
}

/* ---------------------------------------------------------------- 取址实现 */

async function kwGetUrl(musicInfo, quality) {
  // 音质映射：酷我官方免登录接口只保证 mp3（128k）；
  // flac/320k 也按 mp3 请求，拿不到高音质时回退由半音的音质回退链兜底
  const fmt = 'mp3'
  const rid = songId(musicInfo)
  const body = await httpGet(KW_URL(rid, fmt))
  const url = typeof body === 'string' ? body.trim() : ''
  if (!isHttpUrl(url)) throw new Error('酷我接口未返回直链')
  return url
}

async function wyGetUrl(musicInfo, quality) {
  const id = songId(musicInfo)
  let lastError = ''
  for (const br of GD_BR) {
    try {
      const body = await httpGet(GD_URL(id, br))
      let data = body
      if (typeof body === 'string') {
        try { data = JSON.parse(body) } catch { throw new Error('GD 接口响应解析失败') }
      }
      const url = String((data && data.url) || '').trim()
      if (!isHttpUrl(url)) { lastError = 'GD 接口未返回直链'; continue }
      return url
    } catch (err) {
      lastError = err && err.message ? err.message : String(err)
    }
  }
  throw new Error(lastError || '网易云取址失败')
}

/* ---------------------------------------------------------------- 能力声明与分发 */

const HANDLERS = { kw: kwGetUrl, wy: wyGetUrl }

on(EVENT_NAMES.request, async ({ action, source, info }) => {
  if (action !== 'musicUrl') throw new Error('暂不支持该操作')
  const handler = HANDLERS[source]
  if (!handler) throw new Error(`暂不支持平台 ${source}`)
  return handler(info.musicInfo, info.type)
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
