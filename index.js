/**
 * dsh-news-tuner — Host 半边。
 *
 * 两件事：
 *  1. /news-tuner/api   ：读偏好、存偏好、取最近一次抓取结果
 *  2. /news-tuner/fetch ：点了「现在抓一次」就跑一遍抓取
 *
 * 数据目录默认在 ~/.dsh-news-tuner（别人机器上也能直接用），
 * 想指到别处就在插件配置里填 newsDir。
 *
 * 抓取用包内的 fetch.js（纯 Node，无需 python）；也可以用 fetchCommand 换成外部脚本。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

export const name = 'dsh-news-tuner'
export const inject = ['webServer', 'connection']

const HERE = path.dirname(fileURLToPath(import.meta.url))
const DEFAULT_NEWS_DIR = path.join(os.homedir(), '.dsh-news-tuner')
const PREF_FILE = '偏好.json'

const CLASSES = ['钱', '活', '用', '本地', '出行']
const DEFAULT_PREF = {
  weights: { 钱: 1, 活: 1, 用: 1, 本地: 1, 出行: 1 },
  blocked_words: [],
  blocked_src: [],
  local: ['昆明', '云南', '曲靖'],
  role: 'student',
  onboarded: false,
  // 他点过「不看 / 多来点」之后攒出来的偏好：cat 按类别、src 按来源，都是加减分
  learn: { cat: {}, src: {} },
  hidden_links: [],
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return fallback
  }
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(value, null, 1), 'utf8')
}

function latestData(newsDir) {
  const dir = path.join(newsDir, 'data')
  try {
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort()
    if (!files.length) return { date: '', top: [], rest: [] }
    return readJson(path.join(dir, files[files.length - 1]), { date: '', top: [], rest: [] })
  } catch {
    return { date: '', top: [], rest: [] }
  }
}

function readPref(newsDir) {
  const raw = readJson(path.join(newsDir, PREF_FILE), {})
  const weights = { ...DEFAULT_PREF.weights }
  for (const [k, v] of Object.entries(raw.weights || {})) {
    if (CLASSES.includes(k)) weights[k] = Number(v)
  }
  return {
    weights,
    blocked_words: raw.blocked_words || [],
    blocked_src: raw.blocked_src || [],
    local: raw.local && raw.local.length ? raw.local : DEFAULT_PREF.local,
    role: raw.role || DEFAULT_PREF.role,
    onboarded: Boolean(raw.onboarded),
  }
}

/** 跑一次抓取：默认用包内 fetch.js，可用 config.fetchCommand 覆盖。 */
function runFetch(newsDir, config) {
  return new Promise((resolve) => {
    const custom = String(config.fetchCommand || '').trim()
    const [cmd, args] = custom
      ? [custom, []]                                    // 外部脚本：原样调用
      : [process.execPath, [path.join(HERE, 'fetch.js'), '--data-dir', newsDir]]

    const child = spawn(cmd, args, { cwd: HERE, windowsHide: true })
    let out = ''
    const timer = setTimeout(() => child.kill(), 180000)
    child.stdout.on('data', (d) => (out += d.toString()))
    child.stderr.on('data', (d) => (out += d.toString()))
    child.on('error', (err) => {
      clearTimeout(timer)
      resolve({ code: -1, out: `启动抓取失败：${err.message}` })
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      resolve({ code, out: out.slice(-2000) })
    })
  })
}

function send(res, status, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  })
  res.end(body)
}

/** 纯文本回执：准入检查挡下来的时候用。*/
function sendText(res, status, text) {
  res.writeHead(status, {
    'content-type': 'text/plain; charset=utf-8',
    'cache-control': 'no-store',
  })
  res.end(text)
}

function readBody(req) {
  return new Promise((resolve) => {
    let raw = ''
    req.on('data', (c) => (raw += c))
    req.on('end', () => resolve(raw))
  })
}

export function apply(ctx, config = {}) {
  const newsDir = config.newsDir || DEFAULT_NEWS_DIR

  // 首次安装：把目录建好、放一份默认偏好，界面打开就有东西看
  try {
    fs.mkdirSync(path.join(newsDir, 'data'), { recursive: true })
    const prefPath = path.join(newsDir, PREF_FILE)
    if (!fs.existsSync(prefPath)) writeJson(prefPath, DEFAULT_PREF)
  } catch (err) {
    ctx.logger?.warn?.(`[dsh-news-tuner] 初始化数据目录失败：${err.message}`)
  }

  ctx.effect(() =>
    ctx.webServer.register({
      kind: 'prefix',
      path: '/news-tuner',
      async handler(req, res) {
        // 先过宿主的准入检查：Host/Origin + 浏览器认证。
        // 没过就回 401/403，谁也调不到后面的读写（包括触发生效的 /fetch）。
        const rejection = ctx.connection.requestRejection({ headers: req.headers })
        if (rejection) return sendText(res, rejection, rejection === 401 ? 'Unauthorized' : 'Forbidden')

        const url = new URL(req.url || '/news-tuner', 'http://127.0.0.1')

        if (url.pathname === '/news-tuner/api') {
          if (req.method === 'GET') {
            return send(res, 200, { pref: readPref(newsDir), data: latestData(newsDir) })
          }
          if (req.method === 'POST') {
            const body = JSON.parse((await readBody(req)) || '{}')
            const next = { ...readPref(newsDir), ...body }
            writeJson(path.join(newsDir, PREF_FILE), next)
            return send(res, 200, { ok: true, pref: next })
          }
        }

        if (url.pathname === '/news-tuner/feedback' && req.method === 'POST') {
          // 他说「这条不想看 / 多来点」，就记一笔，下一次抓取按这个调分数
          const body = JSON.parse((await readBody(req)) || '{}')
          const pref = readPref(newsDir)
          const learn = pref.learn && typeof pref.learn === 'object' ? pref.learn : { cat: {}, src: {} }
          learn.cat = learn.cat || {}
          learn.src = learn.src || {}
          const step = body.kind === 'more' ? 1 : -1
          for (const c of body.life || []) {
            const v = Number(learn.cat[c] || 0) + 0.1 * step
            learn.cat[c] = Math.max(-1, Math.min(1, Math.round(v * 100) / 100))
          }
          if (body.src) {
            const v = Number(learn.src[body.src] || 0) + 0.2 * step
            learn.src[body.src] = Math.max(-2, Math.min(2, Math.round(v * 100) / 100))
          }
          const hidden = new Set(pref.hidden_links || [])
          if (body.kind === 'hide' && body.link) hidden.add(body.link)
          if (body.kind === 'more' && body.link) hidden.delete(body.link)
          const next = { ...pref, learn, hidden_links: [...hidden].slice(-2000) }
          writeJson(path.join(newsDir, PREF_FILE), next)
          return send(res, 200, { ok: true, prefer: learn })
        }

        if (url.pathname === '/news-tuner/fetch' && req.method === 'POST') {
          const result = await runFetch(newsDir, config)
          return send(res, 200, { ok: result.code === 0, out: result.out, data: latestData(newsDir) })
        }

        send(res, 404, { error: 'not found' })
      },
    }),
  )
}
