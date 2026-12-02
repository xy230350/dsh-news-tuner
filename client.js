/**
 * dsh-news-tuner — Client 半边。
 *
 * 照 dsh-douyin-browser-local 的写法来：走 window.__ModuleLoader__，
 * 用 ctx.slots.inject('settings.section', ...) 等槽位长出来再挂，
 * 而不是一上来直接 register（那样会静默失败）。
 */
window.__ModuleLoader__.load({
  id: 'dsh-news-tuner',
  factory: (require) => {
    const React = require('react')
    const h = React.createElement
    const { useEffect, useState } = React

    const CLASSES = [
      { key: '钱', hint: '房价·利率·学费·社保·税', label: '钱' },
      { key: '活', hint: '就业·考研·落户·加班', label: '活' },
      { key: '用', hint: 'AI·订阅·条款·涨价·下架', label: '用' },
      { key: '本地', hint: '', label: '当地速报' },
      { key: '出行', hint: '快递·高铁·打车·平台', label: '出行' },
    ]

    const S = {
      wrap: { maxWidth: 720, padding: '4px 0 24px', fontSize: 14, lineHeight: 1.6 },
      muted: { color: 'var(--text-tertiary, #8a8a8a)', fontSize: 12.5 },
      card: { border: '1px solid var(--border-secondary, rgba(0,0,0,.12))', borderRadius: 12, padding: '16px 18px', marginBottom: 14 },
      row: { display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 },
      name: { width: 76, flex: 'none' },
      hint: { color: 'var(--text-tertiary, #8a8a8a)', fontSize: 12, width: 150, flex: 'none' },
      slider: { flex: 1, accentColor: 'var(--accent, #2f7a52)' },
      val: { width: 34, textAlign: 'right', fontVariantNumeric: 'tabular-nums', flex: 'none' },
      input: { width: '100%', padding: '7px 10px', borderRadius: 8, border: '1px solid var(--border-secondary, rgba(0,0,0,.16))', background: 'transparent', color: 'inherit', font: 'inherit' },
      btn: { padding: '8px 16px', borderRadius: 8, border: 'none', background: 'var(--accent, #2f7a52)', color: '#fff', font: 'inherit', cursor: 'pointer' },
      btnGhost: { padding: '8px 16px', borderRadius: 8, border: '1px solid var(--border-secondary, rgba(0,0,0,.16))', background: 'transparent', color: 'inherit', font: 'inherit', cursor: 'pointer', marginLeft: 10 },
      item: { display: 'flex', gap: 10, padding: '7px 0', borderTop: '1px solid var(--border-secondary, rgba(0,0,0,.08))' },
      rank: { width: 22, flex: 'none', color: 'var(--text-tertiary, #999)' },
      title: { flex: 1 },
      meta: { color: 'var(--text-tertiary, #999)', fontSize: 12, whiteSpace: 'nowrap', flex: 'none' },
    }

    function SettingsPage() {
      const [pref, setPref] = useState(null)
      const [data, setData] = useState(null)
      const [msg, setMsg] = useState('')
      const [busy, setBusy] = useState(false)
      const fetchNowRef = React.useRef(null)

      useEffect(() => {
        fetch('/news-tuner/api', { cache: 'no-store' })
          .then((r) => r.json())
          .then((j) => {
            setPref(j.pref)
            setData(j.data)
            // 今天还没有数据就自己抓一次，省得每次手动点
            const today = new Date()
            const stamp = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
            const has = j.data && String(j.data.date || '').startsWith(stamp)
            if (!has) setTimeout(() => fetchNowRef.current && fetchNowRef.current(), 300)
          })
          .catch((e) => setMsg('读不到偏好：' + (e && e.message ? e.message : e)))
      }, [])

      if (!pref) return h('div', { style: S.wrap }, h('div', { style: S.muted }, msg || '读取中…'))

      const setW = (k, v) => setPref(Object.assign({}, pref, {
        weights: Object.assign({}, pref.weights, { [k]: Number(v) }),
      }))

      const save = () => {
        setBusy(true)
        fetch('/news-tuner/api', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(pref),
        })
          .then((r) => r.json())
          .then((j) => { setPref(j.pref); setMsg('存好了。下次抓取按这套走。') })
          .catch((e) => setMsg('没存上：' + (e && e.message ? e.message : e)))
          .then(() => setBusy(false))
      }

      const fetchNow = () => {
        setBusy(true)
        setMsg('抓取中，大概二十秒…')
        fetch('/news-tuner/fetch', { method: 'POST' })
          .then((r) => r.json())
          .then((j) => {
            setData(j.data)
            setMsg(j.ok ? '抓完了，下面是新榜。' : '抓取失败：' + String(j.out || '').slice(-200))
          })
          .catch((e) => setMsg('抓取没跑起来：' + (e && e.message ? e.message : e)))
          .then(() => setBusy(false))
      }
      fetchNowRef.current = fetchNow

      const top = (data && data.top) || []
      const vote = (it, kind) => {
        fetch('/news-tuner/feedback', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ kind, link: it.link, src: it.src, life: it.life || [] }),
        })
          .then((r) => r.json())
          .then(() => setMsg(kind === 'hide' ? '这条以后会压低，同类的也会。' : '这条以后会多给，同类的也会。'))
          .catch((e) => setMsg('没记上：' + (e && e.message ? e.message : e)))
      }
      const ranked = top
        .map((it) => {
          const life = it.life || []
          const extra = life.reduce((s, c) => s + (((pref.weights[c] == null ? 1 : pref.weights[c]) - 1) * 1.5), 0)
          return Object.assign({}, it, { now: (it.score || 0) + extra })
        })
        .sort((a, b) => b.now - a.now)
        .slice(0, 10)

      return h('div', { style: S.wrap },
        h('div', { style: { fontWeight: 600, fontSize: 14.5, marginBottom: 4 } }, '调一下滑块，下面的列表立刻重排。'),
        h('div', { style: Object.assign({}, S.muted, { marginBottom: 14 }) }, '不用注册、不上传：偏好和抓取结果都存在你这台电脑上。'),

        h('div', { style: S.card },
          CLASSES.map((c) => h('div', { key: c.key, style: S.row },
            h('div', { style: S.name }, c.label),
            h('div', { style: S.hint }, c.hint),
            h('input', {
              type: 'range', min: 0, max: 3, step: 0.1,
              value: pref.weights[c.key] == null ? 1 : pref.weights[c.key],
              style: S.slider,
              onChange: (e) => setW(c.key, e.target.value),
            }),
            h('div', { style: S.val }, Number(pref.weights[c.key] == null ? 1 : pref.weights[c.key]).toFixed(1)),
          )),

          h('div', { style: { marginTop: 16 } },
            h('div', { style: Object.assign({}, S.muted, { marginBottom: 6 }) }, '我所在的地方'),
            h('input', {
              style: S.input,
              value: (pref.local || []).join(','),
              placeholder: '昆明,云南,曲靖',
              onChange: (e) => setPref(Object.assign({}, pref, {
                local: e.target.value.split(/[,，]/).map((x) => x.trim()).filter(Boolean),
              })),
            }),
          ),

          h('div', { style: { marginTop: 14 } },
            h('div', { style: Object.assign({}, S.muted, { marginBottom: 6 }) }, '屏蔽词（逗号分隔）'),
            h('input', {
              style: S.input,
              value: (pref.blocked_words || []).join(','),
              placeholder: '例：股市,彩票',
              onChange: (e) => setPref(Object.assign({}, pref, {
                blocked_words: e.target.value.split(/[,，]/).map((x) => x.trim()).filter(Boolean),
              })),
            }),
          ),

          h('div', { style: { marginTop: 18, display: 'flex', alignItems: 'center' } },
            h('button', { style: S.btn, onClick: save, disabled: busy }, busy ? '处理中…' : '保存偏好'),
            h('button', { style: S.btnGhost, onClick: fetchNow, disabled: busy }, '现在抓一次'),
            h('span', { style: Object.assign({}, S.muted, { marginLeft: 12 }) }, msg),
          ),
        ),

        h('div', { style: S.card },
          h('div', { style: { display: 'flex', justifyContent: 'space-between', marginBottom: 6 } },
            h('div', { style: { fontWeight: 600 } }, '最近一次抓取'),
            h('div', { style: S.muted }, (data && data.date) || '还没有数据'),
          ),
          ranked.length === 0
            ? h('div', { style: S.muted }, '还没有数据。点上面的「现在抓一次」。')
            : ranked.map((it, i) => h('div', { key: it.link || it.title, style: S.item },
                h('div', { style: S.rank }, String(i + 1)),
                h('div', { style: S.title },
                  h('a', { href: it.link, target: '_blank', rel: 'noreferrer', style: { color: 'inherit', textDecoration: 'none' } }, it.title),
                  h('div', { style: S.muted }, (it.src || '') + ' · ' + (it.time || '')),
                ),
                h('div', { style: S.meta }, Number(it.now).toFixed(1)),
                h('button', {
                  title: '这条不想看',
                  onClick: () => vote(it, 'hide'),
                  style: { border: 'none', background: 'transparent', color: 'var(--text-tertiary,#999)', cursor: 'pointer', padding: '0 2px', fontSize: 15 },
                }, '×'),
                h('button', {
                  title: '这类多来点',
                  onClick: () => vote(it, 'more'),
                  style: { border: 'none', background: 'transparent', color: 'var(--text-tertiary,#999)', cursor: 'pointer', padding: '0 2px', fontSize: 13 },
                }, '↑'),
              )),
        ),
      )
    }

    function apply(ctx) {
      try {
        ctx.slots.inject('settings.section', () =>
          ctx.slots.register(
            { name: 'settings.section', id: 'dsh-news-tuner', order: 61, label: () => '新闻偏好' },
            SettingsPage,
          ),
        )
      } catch (err) {
        console.error('[dsh-news-tuner] register failed', err)
      }
    }

    return { name: 'dsh-news-tuner-settings', inject: ['slots'], apply, SettingsPage }
  },
})
