import {openWorldReferences,showWorldReferenceUpdates} from './world-reference-ui.js'
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char])
const statusNames = { canon: '世界书正文', reference: '参考原件', proposal: '备选事件', superseded: '已替换' }

function api(book, params = {}) {
  return '/api/worldbook?' + new URLSearchParams({ book, ...params })
}

async function request(url, options) {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(45000) })
  if (response.redirected || response.status === 401) throw Error('登录后可使用云端世界书。')
  const result = await response.json()
  if (!response.ok) throw Error(result.message || '世界书暂时无法访问。')
  return result
}

export function worldbookPanel(book, centerQuery = null) {
  return `${centerQuery===null?'<div class="left-actions wr-launch"><button type="button" class="btn outline" data-world-reference-open>引用独立世界或迁移本书设定</button>'+(book.records.world.some(r=>r.worldReference?.follow)?'<span data-world-updates role="status"></span>':'')+'</div>':''}<details class="center-book world-source" data-worldbook="${escape(book.id)}"${centerQuery !== null ? ' data-center-sources' : ''}${centerQuery ? ' open' : ''}>
    <summary>${centerQuery !== null ? '导入原件' : '全量世界书与原文'}</summary>
    <div class="world-source-inner">
      <p data-world-summary role="status">正在读取书内档案…</p>
      <form data-world-search class="toolbar"${centerQuery !== null ? ' hidden' : ''}>
        <label class="search"><input type="search" name="q" value="${escape(centerQuery)}" placeholder="条目、地点、人名或编号" aria-label="查找世界书原文"></label>
        <select name="kind" aria-label="资料类型"><option value="">所有类型</option><option value="canon">世界书正文</option><option value="reference">参考原件</option><option value="proposal">备选事件</option><option value="superseded">已替换</option><option value="full">完整正文</option></select>
        <button type="submit" class="btn outline small">查询</button>
      </form>
      <div data-world-files class="left-actions"></div>
      <div data-world-results class="world-source-results"></div>
      <details class="world-source-upload"${centerQuery !== null ? ' hidden' : ''}>
        <summary>导入或更新原始资料</summary>
        <form data-world-import class="form-grid">
          <label>世界书条目 JSON<input type="file" name="catalog" accept=".json,application/json" required></label>
          <small>目录中的设定条目可填写 aliases（别名）和 keywords（匹配词）。支持字符串数组或用顿号分隔的文字，用于检索和章前选材。</small>
          <label>世界书全文 TXT（旧式世界书可省略）<input type="file" name="canon" accept=".txt,text/plain"></label>
          <button type="submit" class="btn primary">导入本书</button>
        </form>
      </details>
    </div>
  </details>`
}

export function mountWorldbook(panel, onCanvasSource, onConvertSource, uploadSync = {}) {
  if (!panel || panel.dataset.worldMounted) return
  panel.dataset.worldMounted = 'true'
  const book = panel.dataset.worldbook
  const reference=panel.previousElementSibling?.querySelector('[data-world-reference-open]')
  if(reference){reference.onclick=()=>openWorldReferences(book,uploadSync);void showWorldReferenceUpdates(reference.parentElement.querySelector('[data-world-updates]'),book)}
  const search = panel.querySelector('[data-world-search]')
  const upload = panel.querySelector('[data-world-import]')
  const status = panel.querySelector('[data-world-summary]')
  const files = panel.querySelector('[data-world-files]')
  const results = panel.querySelector('[data-world-results]')
  const center = panel.hasAttribute('data-center-sources')
  let loadId = 0
  let sourceDigest
  let page = 0

  async function list(offset = 0) {
    const attempt = ++loadId
    status.textContent = '正在查询档案…'
    try {
      const data = await request(api(book, { ...Object.fromEntries(new FormData(search)), offset }))
      if (attempt !== loadId) return
      page = offset
      const info = data.worldbook
      sourceDigest=info?.digest
      status.textContent = info ? `已导入 ${info.count} 条目录${info.files.canon.provided === false ? '' : '与完整世界书正文'} · 本次查询 ${data.total} 条` : '本书尚未导入原始世界书。'
      if (data.place?.matchedAs !== data.place?.name) status.textContent += ` · 简称「${data.place.matchedAs}」对应「${data.place.name}」`
      files.innerHTML = info && !center ? ['canon', 'catalog'].filter(name=>info.files[name].provided!==false).map(name => `<a class="btn plain small" href="${escape(api(book, { op: 'file', file: name }))}">${name === 'canon' ? '下载完整正文' : '下载原目录'}</a>`).join('') : ''
      results.innerHTML = data.items.map(item => `<details class="world-source-entry" data-world-entry="${escape(item.id)}">
        <summary><strong>${escape(item.title)}</strong><small>${escape(statusNames[item.status] || item.status)} · ${escape(item.id)} · 原文 ${item.length} 字符${item.previewTruncated ? ' · 列表预览已截断' : ''}${item.activation ? ' · '+(item.activation.disable ? '已停用' : item.activation.manualOnly ? '仅供查阅' : item.activation.constant ? '常驻候选' : '关键词激活')+' · 优先级 '+escape(item.activation.order) : ''}</small></summary>
        ${item.activation ? `<p class="world-sample">原编号 ${escape(item.activation.uid ?? '—')} · 主词 ${escape(item.activation.key.join('、') || '—')} · 二级词 ${escape(item.activation.keysecondary.join('、') || '—')}${item.activation.warnings.length ? '<br>'+escape(item.activation.warnings.join('；')) : ''}</p>` : ''}
        <p class="world-sample">${item.previewTruncated ? '<strong>列表预览已截断</strong> · ' : '<strong>列表预览</strong> · '}${escape(item.sample)}</p>
        <div class="world-source-body" data-world-body></div>
      </details>`).join('') + `<div class="left-actions">${offset ? `<button type="button" data-world-page="${Math.max(0, offset - 25)}" class="btn plain small">上一页</button>` : ''}${data.nextOffset != null ? `<button type="button" data-world-page="${data.nextOffset}" class="btn plain small">下一页</button>` : ''}</div>`
    } catch (error) {
      if (attempt === loadId) status.textContent = error.message
    }
  }

  async function read(entry, offset = 0) {
    const target = entry.querySelector('[data-world-body]')
    if (!offset) target.textContent = '正在读取原文…'
    else {
      target.querySelector('[data-world-read]')?.remove()
      target.querySelector('[data-world-page-status]')?.remove()
    }
    try {
      const item = await request(api(book, { op: 'entry', id: entry.dataset.worldEntry, offset }))
      if (!offset) target.textContent = ''
      if (!offset && uploadSync.editOriginal) {
        const edit=document.createElement('button')
        edit.type='button';edit.className='btn outline small';edit.textContent='编辑本书修订'
        edit.addEventListener('click',async()=>{edit.disabled=true;try{await uploadSync.editOriginal(item,item.sourceDigest || sourceDigest)}catch(error){status.textContent=error.message}finally{edit.disabled=false}})
        target.append(edit)
      }
      if (!offset && onCanvasSource) {
        const link = document.createElement('button')
        link.type = 'button'
        link.className = 'btn outline small'
        link.textContent = '在叙事画布中引用'
        link.addEventListener('click', () => onCanvasSource(item))
        target.append(link)
      }
      if (!offset && !center) {
        if (onConvertSource) {
          const convert = document.createElement('button')
          convert.type='button';convert.className='btn outline small';convert.textContent='从原文生成画布'
          convert.addEventListener('click',()=>onConvertSource(item))
          target.append(convert)
        }
        const propose=document.createElement('button')
        propose.type='button';propose.className='btn outline small';propose.textContent='从原文提议关系'
        propose.dataset.relationRequest='world_sources';propose.dataset.sourceId=item.id
        target.append(propose)
      }
      const header = document.createElement('small')
      if (!offset && item.source.file) {
        const span = item.source.lines || item.source.paragraphs
        header.textContent = `来源 ${item.source.file}${span ? ` · ${item.source.lines ? '行' : '段'} ${span.join('–')}` : ''}`
        target.append(header)
      }
      const body = document.createElement('p')
      body.textContent = item.body
      target.append(body)
      const pageStatus = document.createElement('small')
      pageStatus.dataset.worldPageStatus = ''
      pageStatus.textContent = item.truncated ? `已显示 ${item.readUntil}/${item.length} 字符 · 后续原文尚未显示` : `已显示完整原文 · ${item.length} 字符`
      target.append(pageStatus)
      if (item.nextOffset != null) {
        const next = document.createElement('button')
        next.type = 'button'
        next.className = 'btn outline small'
        next.dataset.worldRead = item.nextOffset
        next.textContent = '继续读取'
        target.append(next)
      }
      entry.dataset.worldLoaded = 'true'
    } catch (error) {
      if (!offset) target.textContent = error.message
      else {
        const retry = document.createElement('button')
        retry.type = 'button'
        retry.className = 'btn outline small'
        retry.dataset.worldRead = offset
        retry.textContent = '重试读取'
        target.append(retry)
        status.textContent = error.message
      }
    }
  }

  panel.addEventListener('toggle', event => {
    if (event.target === panel && panel.open && !loadId) void list()
    else if (event.target.dataset.worldEntry && event.target.open && !event.target.dataset.worldLoaded) void read(event.target)
  }, true)
  if (panel.open && !loadId) void list()
  panel.addEventListener('click', event => {
    const button = event.target.closest('button')
    if (button?.hasAttribute('data-world-page')) void list(Number(button.dataset.worldPage))
    if (button?.hasAttribute('data-world-read')) void read(button.closest('[data-world-entry]'), Number(button.dataset.worldRead))
  })
  search.addEventListener('submit', event => {
    event.preventDefault()
    void list()
  })
  upload.addEventListener('submit', async event => {
    event.preventDefault()
    const button = upload.querySelector('button')
    button.disabled = true
    status.textContent = '正在导入并建立索引…'
    try {
      await uploadSync.before?.()
      const info=await request(api(book), { method: 'POST', body: new FormData(upload) })
      uploadSync.after?.(book,info.worldbookVersion)
      upload.reset()
      upload.closest('details').open = false
      await list(page)
    } catch (error) {
      status.textContent = error.message
    } finally {
      button.disabled = false
    }
  })
}

export async function writingSources(book, chapter, instruction, worldbookApproval, canvasSelection, workflow = {}) {
  const readPage = page => request(api(book.id, { op: 'context', chapter: chapter.id }), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...workflow,scene: chapter.scene, muted: chapter.muted?.world, instruction, worldEnabled: book.modules.world, worldbookApproval, canvasSelection,...page }),
  })
  const result=await readPage()
  if(result.phase!=='ready') return result
  let offset=result.contextPage?.nextOffset
  while(offset!=null) {
    const part=await readPage({contextOffset:offset,contextKey:result.contextPage.key})
    if(part.phase!=='ready' || part.contextPage?.key!==result.contextPage.key || part.contextPage.offset!==offset) throw Error('取材已变化，请重新确认。')
    result.context+=part.context
    offset=part.contextPage.nextOffset
  }
  if (result.contextPage) {
    result.contextPage.nextOffset=null
    result.contextTruncated=false
    for(const rows of Object.values(result.loaded)) for(const row of rows) {row.complete=true;row.includedLength=row.end-row.start}
  }
  return result
}

export function worldSourcePage(bookId, id, offset = 0,revisionOf) {
  return request(api(bookId, {op:'entry',id,offset,...(revisionOf?{revisionOf}:{})}))
}
