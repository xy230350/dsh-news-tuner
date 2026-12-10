/**
 * dsh-news-tuner — 抓取 + 打分（纯 Node，无依赖）。
 *
 * 用法：node fetch.js --data-dir <目录>
 * 读 <目录>/偏好.json，写 <目录>/data/YYYY-MM-DD.json。
 *
 * 源清单读同目录的 sources.json（与 _runtime/tools/每日要闻.py 共用一份），
 * 读不到就用文件末尾的兜底列表。
 *
 * 打分 = 源权重 + 生活相关（1.5 × min(命中类别权重和, 2)） + 热度
 *        不沾生活、又不是科技源、也没有热度 → −4
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const args = process.argv.slice(2)
const di = args.indexOf('--data-dir')
const DATA_DIR = di >= 0 ? args[di + 1] : path.join(os.homedir(), '.dsh-news-tuner')

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SOURCES_FILE = path.join(HERE, 'sources.json')

const CLASSES = ['钱', '活', '用', '本地', '出行']
const DEFAULT_PREF = { weights: Object.fromEntries(CLASSES.map((c) => [c, 1])), blocked_words: [], blocked_src: [], local: ['昆明', '云南', '曲靖'], role: 'student', onboarded: false }

// 社区源的「热度」换算：按源的 kind 从 sources.json 里挑
const BOOST = {
  'Hacker News': (h) => Math.min((h.points || 0) / 150, 3),
  Lobsters: (h) => Math.min((h.score || 0) / 40, 2),
}

function loadSources() {
  const fallback = {
    rss: [
      ['中新网·国内', 'https://www.chinanews.com.cn/rss/scroll-news.xml', 2.6, 'cn'],
      ['中新网·财经', 'https://www.chinanews.com.cn/rss/finance.xml', 2.0, 'cn'],
      ['中新网·社会', 'https://www.chinanews.com.cn/rss/society.xml', 1.6, 'cn'],
      ['IT之家', 'https://www.ithome.com/rss/', 1.2, 'tech'],
      ['少数派', 'https://sspai.com/feed', 0.9, 'tech'],
      ['机核', 'https://www.gcores.com/rss', 1.0, 'tech'],
    ],
    json: [
      ['Hacker News', 'https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=15', 1.4, 'hn'],
      ['Lobsters', 'https://lobste.rs/hottest.json', 1.3, 'lob'],
    ],
  }
  try {
    const cfg = JSON.parse(fs.readFileSync(SOURCES_FILE, 'utf8'))
    const rss = (Array.isArray(cfg.rss) ? cfg.rss : [])
      .filter((s) => s && s.src && s.url)
      .map((s) => [s.src, s.url, Number(s.w) || 1, s.kind || ''])
    const json = (Array.isArray(cfg.json) ? cfg.json : [])
      .filter((s) => s && s.src && s.url)
      .map((s) => [s.src, s.url, Number(s.w) || 1, s.kind || ''])
    if (rss.length) return { rss, json }
  } catch {
    // 源清单坏了就用兜底，不让抓取整个挂掉
  }
  return fallback
}

const SOURCES = loadSources()

// 科技/生活类源：用来兜底，不让时政通稿把科技整条挤没
const TECH_KINDS = new Set(['tech', 'hn', 'lob', 'gh'])
const TECH_SRC = new Set(
  [...SOURCES.rss, ...SOURCES.json].filter((s) => TECH_KINDS.has(s[3])).map((s) => s[0]),
)

// 通稿腔：加快推进/发布行动计划/惠民/捷报频传 这类，降权不删除
const GOV = /(加快|推进|促进|深化|打造|建设|实施)(.{0,8})(行动|计划|试点|示范|工程)|民众|群众|惠民|捷报频传|同场竞技|座谈|调研/

const LIFE = {
  钱: /物价|房价|房贷|利率|降息|加息|学费|工资|薪|补贴|公积金|社保|医保|房租|房产|税|养老金|存款|理财|消费券|收费|金价|银价|黄金|白银|粮价|粮食|农产品|油价|汇率|CPI|PPI|通胀|人民币|中间价/,
  活: /就业|失业|招聘|求职|裁员|考公|考研|应届|毕业生|实习|编制|劳动|加班|工时|人才|落户|开学|放假|考试|宿舍/,
  用: /AI|人工智能|大模型|ChatGPT|Claude|GPT|订阅|会员|涨价|停服|下架|隐私|数据|条款|更新|版本/,
  出行: /快递|物流|高铁|机票|高速|地铁|公交|网约车|打车|平台|抖音|微信|淘宝|京东|拼多多|直播/,
}

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return fallback }
}

function loadPref() {
  const raw = readJson(path.join(DATA_DIR, '偏好.json'), {})
  const p = { ...DEFAULT_PREF, ...raw }
  p.weights = { ...DEFAULT_PREF.weights, ...(raw.weights || {}) }
  if (!Array.isArray(p.local) || !p.local.length) p.local = DEFAULT_PREF.local
  return p
}

function localRe(pref) {
  const words = (pref.local || []).map((s) => String(s).trim()).filter(Boolean)
  if (pref.role === 'student') words.push('本校', '学校', '校园')
  words.push('当地新闻', '本地新闻')
  return new RegExp(words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'))
}

function stripTags(s) {
  return String(s || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
}

async function get(url, timeout = 20000) {
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), timeout)
  try {
    const res = await fetch(url, { signal: ctl.signal, headers: { 'user-agent': 'Mozilla/5.0 dsh-news-tuner' } })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return await res.text()
  } finally {
    clearTimeout(timer)
  }
}

function parseRss(xml) {
  const out = []
  const blocks = xml.split(/<item[\s>]/i).slice(1)
  for (const b of blocks) {
    const title = stripTags((b.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1])
    const link = stripTags((b.match(/<link[^>]*>([\s\S]*?)<\/link>/i) || [])[1])
    const date = stripTags((b.match(/<pubDate[^>]*>([\s\S]*?)<\/pubDate>/i) || [])[1])
    if (!title || !link) continue
    const t = date ? new Date(date) : new Date()
    out.push({ title, link, time: isNaN(t) ? new Date() : t })
  }
  return out
}

function fmt(d) {
  const p = (n) => String(n).padStart(2, '0')
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

function scoreOf(it, pref, lifeRe) {
  let s = it.w
  const names = []
  for (const c of ['钱', '活', '用', '出行']) {
    if (LIFE[c].test(it.title)) names.push(c)
  }
  if (lifeRe.test(it.title)) names.push('本地')
  const life = names.reduce((a, c) => a + (Number(pref.weights[c]) || 1), 0)
  if (life > 0) s += 1.5 * Math.min(life, 2)
  else if (!TECH_SRC.has(it.src)) s -= 4
  // 政务通稿/通稿腔降权（他 2026-12-02：不重要的没必要记，例：某地发布某某行动计划）
  // 经济/民生物价类不走通稿腔降权（2026-12-04 他提：金价粮价这类要看）
  const ECON = /金价|银价|黄金|白银|粮价|粮食|农产品|油价|汇率|物价|通胀|就业|失业|GDP|预期下调|降息|加息/
  if (GOV.test(it.title) && !ECON.test(it.title)) s -= 1.2
  // 全国性通讯社稿：没打中他本地地名，就没那么相关
  // 只有「国内/国际/滚动」这三路全国通稿才扣；财经、社会两路本来就是民生向（2026-12-04 改）
  if (['中新网·国内', '中新网·国际', '中新网·滚动'].includes(it.src) && !names.includes('本地')) s -= 2
  // 他自己点出来的偏好：类别加减分 + 来源加减分（index.js 的 /feedback 写入）
  const learn = pref.learn && typeof pref.learn === 'object' ? pref.learn : null
  if (learn) {
    for (const c of names) s += Number(learn.cat?.[c] || 0)
    s += Number(learn.src?.[it.src] || 0)
  }
  s += it.boost
  it.life = names
  return Math.round(s * 100) / 100
}

async function main() {
  const pref = loadPref()
  const lifeRe = localRe(pref)
  const items = []
  const errors = []

  for (const [src, url, w] of SOURCES.rss) {
    try {
      const xml = await get(url)
      for (const it of parseRss(xml)) items.push({ ...it, src, w, boost: 0 })
    } catch (e) {
      errors.push(`${src}: ${e.message}`)
    }
  }

  for (const [src, url, w] of SOURCES.json) {
    try {
      const data = JSON.parse(await get(url))
      const list = Array.isArray(data) ? data : data.hits || []
      const boost = BOOST[src] || (() => 0)
      for (const h of list.slice(0, 15)) {
        const link = h.url || h.comments_url || `https://news.ycombinator.com/item?id=${h.objectID || ''}`
        const raw = h.title || h.comments_url || ''
        if (!raw || !link) continue
        items.push({
          title: stripTags(raw),
          link,
          time: new Date(h.created_at || h.created_at_i * 1000 || Date.now()),
          src, w, boost: boost(h),
        })
      }
    } catch (e) {
      errors.push(`${src}: ${e.message}`)
    }
  }

  // 去重 + 黑名单
  const seen = new Set()
  const clean = []
  for (const it of items) {
    const key = it.link.split('?')[0]
    if (seen.has(key)) continue
    seen.add(key)
    if (pref.blocked_src?.includes(it.src)) continue
    if ((pref.blocked_words || []).some((w) => w && it.title.includes(w))) continue
    if ((pref.hidden_links || []).includes(it.link)) continue
    it.score = scoreOf(it, pref, lifeRe)
    clean.push(it)
  }

  clean.sort((a, b) => b.score - a.score)
  const top = clean.slice(0, 12).map((it) => ({
    title: it.title, src: it.src, link: it.link, time: fmt(it.time),
    score: it.score, life: it.life || [], boost: Math.round(it.boost * 100) / 100,
  }))
  const rest = clean.slice(12, 36).map((it) => ({
    title: it.title, src: it.src, link: it.link, time: fmt(it.time),
    score: it.score, life: it.life || [], boost: Math.round(it.boost * 100) / 100,
  }))

  const now = new Date()
  const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  const outDir = path.join(DATA_DIR, 'data')
  fs.mkdirSync(outDir, { recursive: true })
  const payload = {
    date: `${stamp} ${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}`,
    weights: pref.weights,
    blocked_words: pref.blocked_words || [],
    top, rest,
  }
  fs.writeFileSync(path.join(outDir, `${stamp}.json`), JSON.stringify(payload, null, 1), 'utf8')

  // 给人看的版本：从全部条目里挑 10 条，同一来源最多 2 条，免得一家的稿子占满
  const KEEP = 10
  const keep = []
  const perSrc = new Map()
  for (const it of clean) {
    const n = perSrc.get(it.src) || 0
    if (n >= 2) continue
    perSrc.set(it.src, n + 1)
    keep.push(it)
    if (keep.length >= KEEP) break
  }
  const lines = [`# 每日要闻 ${stamp} ${payload.date.slice(11)}`, '', `今日留下 ${keep.length} 条（共抓 ${clean.length} 条）`, '']
  keep.forEach((it, i) => {
    lines.push(`${i + 1}. **${it.title}**  `)
    lines.push(`   ${it.src} · ${fmt(it.time)} · <${it.link}>`)
  })
  fs.writeFileSync(path.join(DATA_DIR, `${stamp}.md`), lines.join('\n') + '\n', 'utf8')

  console.log(`ok ${stamp} 抓取 ${clean.length} 条，进榜 ${top.length} 条`)
  if (errors.length) console.log('失败：' + errors.join(' / '))
}

main().catch((e) => {
  console.error('fetch 失败：' + e.message)
  process.exit(1)
})
