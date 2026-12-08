const escape = value => String(value ?? '').replace(/[&<>"']/gu, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char])
const number = value => Number(value || 0).toLocaleString('zh-CN')

export const taskTypes = {new:'新章节',continue:'续写',scene:'局部场景',revise:'局部修改',polish:'整章润色',outline:'剧情构思'}
const fieldNames = ['taskType','draftScope','characters','location','storyYear','viewpoint','storyEventId','sceneGoal','authorDecision','requiredSources']
const draftKey = (book, chapter) => 'bailong-scene-request:' + book.id + '/' + chapter.id
const forms = new Map()

export function sceneForm(book,chapter) {
  const key = draftKey(book,chapter)
  if (!forms.has(key)) {
    let saved
    try { saved = JSON.parse(sessionStorage.getItem(key) || '{}') } catch { saved = {} }
    forms.set(key, Object.fromEntries(fieldNames.filter(name => typeof saved?.[name] === 'string').map(name => [name,saved[name]])))
  }
  return forms.get(key)
}

export function rememberSceneField(book,chapter,name,value) {
  if (!fieldNames.includes(name)) return
  const form = sceneForm(book,chapter)
  form[name] = value
  try { sessionStorage.setItem(draftKey(book,chapter), JSON.stringify(form)) } catch { /* Kept for this session. */ }
}

export function sceneFormFields(book,chapter,selection,field) {
  const data = sceneForm(book,chapter)
  const events=(book.canvas?.nodes||[]).filter(n=>n.story?.type==='event'&&n.timing?.chapterId===chapter.id)
  const legacyType = {polish:'polish',rewrite:'revise',custom:'scene'}[chapter.mode]
  const type = data.taskType || legacyType || (chapter.manuscript.trim() ? 'continue' : 'new')
  return `${field('写作任务','taskType',type,{type:'select',choices:taskTypes})}
    <details class="scene-settings"><summary>本场取材设置</summary><div class="form-grid">
      ${field('出场人物','characters',data.characters,{placeholder:'按姓名填写，多人用顿号隔开'})}
      ${field('所在地','location',data.location ?? chapter.scene.region)}
      ${field('故事年份','storyYear',data.storyYear,{type:'number',min:0,max:999999})}
      ${field('叙述视角','viewpoint',data.viewpoint,{placeholder:'输入人物全名可查看其已知信息'})}
      ${events.length?field('场景开始时点','storyEventId',data.storyEventId||'',{type:'select',choices:{'':'本章开始',...Object.fromEntries(events.map(n=>[n.id,n.title]))}}):''}
      ${field('这场戏要发生的变化','sceneGoal',data.sceneGoal,{wide:true,placeholder:'描述本场景结束时希望发生的变化'})}
      ${field('本轮已确定的设定','authorDecision',data.authorDecision,{wide:true,type:'textarea',rows:2,placeholder:'如与旧资料矛盾，按这里的明确决定处理'})}
      ${field('点名使用的资料','requiredSources',data.requiredSources,{wide:true,type:'textarea',rows:2,placeholder:'每行一项，填写资料标题或编号'})}
      ${field('带入原稿','draftScope',data.draftScope || 'auto',{wide:true,type:'select',choices:{auto:'随任务选取（续写接章末，修改用原选段）',nearby:'选段及邻近上下文（仅改选段）',full:'本章全文',none:'不带原稿'}})}
    </div></details>
    <p class="selection-note" data-writing-selection ${selection?'':'hidden'}>${selection?`已选中 ${number(selection.source.length)} 个字符`:''}</p>`
}

export function workflowArguments(form) {
  const named = [...new Set(String(form.requiredSources || '').split(/[\n、，,]/u).map(item=>item.trim()).filter(Boolean))]
  return Object.fromEntries(Object.entries({
    taskType:form.taskType, characters:form.characters?.trim(), location:form.location?.trim(), viewpoint:form.viewpoint?.trim(),storyEventId:form.storyEventId,
    sceneGoal:form.sceneGoal?.trim(), authorDecision:form.authorDecision?.trim(), requiredSources:named.length ? named : undefined,
    storyYear:form.storyYear === '' || form.storyYear == null ? undefined : Number(form.storyYear),
  }).filter(([,value])=>value !== undefined && value !== ''))
}

const kinds = {skills:'写作 Skill',characters:'角色卡',plots:'剧情',world:'书内世界书',world_sources:'世界书原件',book:'书内资料',archive:'世界书原件',canvas:'叙事画布',author:'作者决定'}
const statuses = {confirmed:'已确认',author:'作者确认',canon:'世界书正文',reference:'参考原件',source:'原文',proposal:'提案',inferred:'推断',excluded:'未采用',omitted:'未采用',draft:'待定'}

export function sourceManifest(packet) {
  if (!packet) return ''
  const rows=packet.manifest || []
  const included=rows.filter(row=>row.summaryLength > 0)
  const missing=packet.missingSources || []
  const missingCast=packet.missingParticipants || []
  const ignored=rows.filter(row=>!(row.summaryLength > 0))
  function list(entries) {
    return entries.map(row => {
      const ranges = (row.ranges || []).map(range=>`${range.field ? escape(range.field)+' ' : ''}${number(range.start)}–${number(range.end)}`).join('，')
      return `<details class="source-receipt"><summary><strong>${escape(row.title || row.id)}</strong><small>${escape(kinds[row.sourceType] || row.sourceType)} · ${number(row.summaryLength)} 字符</small></summary>
        <p>${escape(row.reason)}${row.trimmed ? ' · 已按本场取舍' : ''}</p>
        <p>${escape(row.priority)} · ${escape(statuses[row.status] || row.status)} · 原资料 ${number(row.originalLength)} 字符${ranges ? ' · 引用范围 '+ranges : ''}${row.budgetLimited ? ' · 按本次预算精简' : ''}${row.conflict ? ' · 已排除冲突内容' : ''}${row.stageChapter ? ' · 生效阶段 '+escape(row.stageChapter) : ''}</p>
        <small>来源 <code>${escape(row.id)}</code>${row.version ? ' · 版本 <code>'+escape(row.version)+'</code>' : ''}</small></details>`
    }).join('')
  }
  return `<div class="source-manifest"><h3>本场取材</h3><p>资料原长 ${number(packet.originalLength)} 字符，编入 ${number(packet.compiledLength)} 字符。共采用 ${included.length} 项。</p>
    ${missing.length ? `<aside class="review-chronology"><strong>未能找到点名的资料</strong><p>${missing.map(escape).join('、')}</p></aside>` : ''}
    ${missingCast.length ? `<aside class="review-chronology"><strong>这些出场人物没有可用的角色卡</strong><p>${missingCast.map(escape).join('、')}</p></aside>` : ''}
    ${list(included)}
    ${ignored.length ? `<details class="sources-skipped"><summary>本次未采用的 ${ignored.length} 项</summary>${list(ignored)}</details>` : ''}</div>`
}

export function conflictFields(conflicts) {
  return conflicts.map((item,i)=>`<fieldset class="workflow-conflict"><legend>${escape(item.label)}</legend>
    ${item.options.map(option=>`<label><input type="radio" name="decision-${i}" value="${escape(option.sourceId)}" ${option.selectable===false?'disabled':'required'}>
      <span><strong>${escape(option.title || option.sourceId)}</strong>${option.selectable===false?' · 较低优先级':''}<q>${escape(option.quote)}</q><small>${escape(option.field || '')}${Number.isInteger(option.start)?' · '+number(option.start)+'–'+number(option.end):''}</small></span></label>`).join('')}</fieldset>`).join('')
}

export function resolvedNotices(packet) {
  const rows=(packet?.conflicts || []).filter(item=>item.resolved)
  return rows.length ? `<details class="sources-skipped"><summary>已裁决的 ${rows.length} 处设定差异</summary>${rows.map(row=>{
    const winner=row.options.find(option=>option.sourceId===row.winner)
    return `<p><strong>${escape(row.label)}</strong> · 本次采用 ${escape(row.acceptedValue || winner?.title || row.winner)}${winner?.quote ? ' · '+escape(winner.quote) : ''}</p>`
  }).join('')}<p>如需长期沿用，可到本书对应条目更新设定。</p></details>` : ''
}

function issueList(rows, draft) {
  return rows.map((issue,i) => {
    const start=Number(issue.start), end=Number(issue.end)
    const located=Number.isSafeInteger(start) && Number.isSafeInteger(end) && start>=0 && end>start && draft.slice(start,end)===issue.quote
    return `<article class="review-finding"><h4>${escape(issue.category)}${located ? `<small>第 ${number(start+1)}–${number(end)} 个字符</small>` : ''}</h4><blockquote>${escape(issue.quote)}</blockquote>
      <p>${escape(issue.reason)}</p>${located ? `<button type="button" class="btn plain small" data-passage="${i}">查看上下文</button><p class="review-excerpt" hidden>${escape(draft.slice(Math.max(0,start-90),start))}<mark>${escape(issue.quote)}</mark>${escape(draft.slice(end,end+90))}</p>` : ''}</article>`
  }).join('')
}

export function openManuscriptReview({book,chapter,source,authorRequest,showDialog,dialog,closeButton}) {
  const original = source === 'suggestion' ? chapter.suggestion : chapter.manuscript
  const target = source === 'suggestion' ? '待审建议' : '章节正文'
  const constraints=[authorRequest.authorDecision,authorRequest.viewpoint && '叙述视角：'+authorRequest.viewpoint,authorRequest.sceneGoal && '本场变化：'+authorRequest.sceneGoal].filter(Boolean).join('\n')
  const args={book:book.id, chapter:chapter.id,draft:original,instruction:authorRequest.instruction,characters:authorRequest.characters,constraints}
  let active
  let reviewKey
  let runs=0
  async function fetchReport(action) {
    const number=++runs
    const token=active
    token.querySelectorAll('button').forEach(button=>button.disabled=true)
    token.querySelector('[data-review-status]').textContent=action==='request'?'正在发送复检委托…':'正在读取复检意见…'
    try {
      const response=await fetch('/api/manuscript-review',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...args,...(reviewKey ? {reviewKey}:{}),...(action ? {action}:{})}),signal:AbortSignal.timeout(45000)})
      if(response.redirected || response.status===401) throw Error('登录书屋后可复检本章。')
      const result=await response.json()
      if(!response.ok) throw Error(result.message || '本次复检暂不可用。')
      if(number!==runs || !dialog.open || !token.isConnected) return
      reviewKey=result.reviewKey
      const received=Array.isArray(result.report?.issues)
      const status=received ? '助手已回传逐条意见。' : action==='request' || result.requested ? '已委托。在已连接的 ChatGPT 或 Codex 中说「复检《'+book.project.title+'》的《'+chapter.title+'》」，完成后点击「查看回传」。' : '初筛已完成。可委托助手结合上下文复核。'
      token.innerHTML=`<p data-review-status role="status">${escape(status)}</p><div class="left-actions"><button type="button" class="btn outline small" data-action-request>委托助手复检</button><button type="button" class="btn plain small" data-action-refresh>查看回传</button></div>
        ${received ? `<section><h3>助手复检</h3>${issueList(result.report.issues,original) || '<p>助手未列出需要修改的问题。</p>'}</section>` : ''}
        <section><h3>规则初筛</h3>${issueList(result.issues || [],original) || '<p>本轮初筛未定位到问题。</p>'}</section>`
      token.querySelector('[data-action-request]').onclick=()=>fetchReport('request')
      token.querySelector('[data-action-refresh]').onclick=()=>fetchReport()
      token.querySelectorAll('[data-passage]').forEach(button=>button.onclick=()=>{
        const excerpt=button.nextElementSibling; excerpt.hidden=!excerpt.hidden
        button.setAttribute('aria-expanded',String(!excerpt.hidden))
      })
    } catch(error) {
      if(dialog.open && token.isConnected && number===runs) {
        token.querySelector('[data-review-status]').textContent=error.message
        token.querySelectorAll('button').forEach(button=>button.disabled=false)
        if (!token.querySelector('button')) {
          const retry=document.createElement('button')
          retry.type='button';retry.className='btn outline small';retry.textContent='重新读取';retry.onclick=()=>fetchReport()
          token.append(retry)
        }
      }
    }
  }
  showDialog(target+'复检',`<p>${escape(chapter.title)} · ${number(original.length)} 字符</p><div class="manuscript-review" data-review-result><p data-review-status role="status"></p></div>`,closeButton.replace('取消','关闭'))
  active=dialog.querySelector('[data-review-result]')
  void fetchReport()
}
