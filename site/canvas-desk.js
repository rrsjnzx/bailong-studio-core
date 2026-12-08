import { applyCanvas, canvasSources } from './canvas-model.js'
import { createCanvasSnapshot, diffCanvasSnapshot, restoreCanvasSnapshot, removeCanvasSnapshot } from './canvas-history.js'
import { previewTextToCanvas, previewCanvasToText, applyCanvasText } from './canvas-text.js'
import { timeline } from './books.js'
import { filterCanvasRelations, reviewNarrative, setNarrativeException } from './canvas-review.js'
import { arcLabels, arcPeople, saveArcBeat, volumeArc } from './volume-arc.js'

const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const btn = (cmd, label, id = '') => `<button type="button" class="btn outline small" data-desk="${cmd}" data-id="${esc(id)}">${esc(label)}</button>`
const empty = text => `<p class="canvas-desk-empty">${esc(text)}</p>`
const options = rows => rows.map(([value,label]) => `<option value="${esc(value)}">${esc(label)}</option>`).join('')
const submit = label => `<button type="submit" class="btn primary">${esc(label)}</button>`
const graph = book => book.canvas || { nodes:[], edges:[] }
const itemName = (item, nodes) => item?.title || (item && [nodes.get(item.from)?.title,item.label,nodes.get(item.to)?.title].filter(Boolean).join(' · ')) || '未命名'
const kindName = { chapters:'章节细纲', plots:'剧情', characters:'角色', world:'世界书', skills:'写作 Skill', world_sources:'世界书原件' }
const stateName = { plan:'计划', proposed:'AI 提案', confirmed:'已确认' }
const fieldNames = { title:'标题',body:'内容',label:'关系名',from:'起点',to:'终点',direction:'方向',parentId:'父卡片',spaceId:'关联画布',kind:'分类',lane:'主线',notes:'分侧备注',layouts:'分侧布局',status:'状态',source:'来源',timing:'阶段与知情范围',arc:'人物经历',x:'横坐标',y:'纵坐标',collapsed:'折叠' }

export function canvasDesk() {
  return `<nav class="canvas-desk" aria-label="画布创作工具" data-canvas-desk>
    ${btn('text','文字互转')}${btn('matrix','章节矩阵')}${btn('path','关联检索')}${btn('timing','阶段与顺序')}${btn('audit','创作检查')}${btn('history','作品版本')}
  </nav>`
}

// Matrix cells point back to existing text, stages, cards or relationships.
// A name in prose provides a passage to inspect, without declaring attendance.
export function chapterMatrix(book) {
  const { nodes,edges } = graph(book)
  const byId = new Map(nodes.map(n => [n.id,n]))
  const owners = new Map()
  function chaptersOf(id) {
    if (owners.has(id)) return owners.get(id)
    const seen = new Set(), found = new Set(), queue = [id]
    while (queue.length) {
      const key = queue.pop()
      if (seen.has(key)) continue
      seen.add(key)
      const node = byId.get(key)
      if (node?.source?.type === 'chapters') found.add(node.source.id)
      if (node?.parentId) queue.push(node.parentId)
      if (node?.spaceId) {
        const edge = edgeById.get(node.spaceId)
        if (edge) queue.push(edge.from,edge.to)
      }
    }
    owners.set(id,found)
    return found
  }
  const edgeById = new Map(edges.map(e => [e.id,e]))
  const rows = [], byNode = new Map(), bySource = new Map(), byName=new Map()
  const sourceKey = (type,id)=>JSON.stringify([type,id])
  function addRow(node,recordOnly=false) {
    const key=node.source && sourceKey(node.source.type,node.source.id)
    let row=key && bySource.get(key)
    if (!row) {
      row={node,recordOnly,cells:new Map()}
      rows.push(row)
      if (key) bySource.set(key,row)
    }
    const name=node.title.trim()
    if (name) {
      if (!byName.has(name)) byName.set(name,new Set())
      byName.get(name).add(row)
    }
    if (!recordOnly) byNode.set(node.id,row)
    return row
  }
  for (const n of nodes) if (!['chapters','skills'].includes(n.source?.type)) addRow(n)
  for (const type of ['characters','plots','world']) {
    for (const item of book.records[type]) addRow({id:item.id,title:item.title,lane:type==='plots'?'plot':'world',source:{type,id:item.id}},true)
  }
  function addCell(row,chapterId,hit) {
    if (!row || !chapterId) return
    if (!row.cells.has(chapterId)) row.cells.set(chapterId,[])
    const list=row.cells.get(chapterId)
    if (!list.some(h=>h.cellType===hit.cellType && h.id===hit.id)) list.push(hit)
  }
  for (const edge of edges) {
    for (const [object,other] of [[edge.from,edge.to],[edge.to,edge.from]]) {
      const row = byNode.get(object)
      if (!row) continue
      for (const chapterId of chaptersOf(other)) {
        addCell(row,chapterId,{...edge,cellType:'edge'})
      }
    }
  }
  for (const node of nodes) {
    const row=byNode.get(node.id)
    if (!row) continue
    for (const chapterId of new Set([...chaptersOf(node.id),node.timing?.chapterId].filter(Boolean))) {
      const label=node.status==='proposed'?'待确认':node.timing?.occurrence==='occurred'?'已发生':node.status==='plan'?'计划':'章内资料'
      addCell(row,chapterId,{id:node.id,label,cellType:'node'})
    }
  }
  for (const type of ['characters','world']) for (const stage of book.stages[type]) {
    addCell(bySource.get(sourceKey(type,stage.recordId)),stage.chapterId,
      {id:stage.recordId,source:{type,id:stage.recordId,chapterId:stage.chapterId},label:'阶段变化',cellType:'source'})
  }
  for (const chapter of book.chapters) {
    for (const [id,label] of [[chapter.scene.volume,'所属分卷'],[chapter.scene.event,'本章事件']]) if (id) {
      addCell(bySource.get(sourceKey('plots',id)),chapter.id,{id,source:{type:'plots',id},label,cellType:'source'})
    }
    for (const [name,matches] of byName) {
      const start=chapter.manuscript.indexOf(name)
      if (start<0) continue
      for (const row of matches) addCell(row,chapter.id,{id:chapter.id,label:'正文提及',cellType:'mention',start,end:start+name.length})
    }
  }
  return rows
}

// Traverse existing edges only. Reconstruct one shortest path and its actual
// directions, with a depth ceiling from the author.
export function canvasPath(canvas, start, end, depth, mode = 'all', label = '') {
  const adjacency = new Map(canvas.nodes.map(n => [n.id,[]]))
  for (const edge of canvas.edges) {
    if (label && edge.label !== label) continue
    if (mode === 'all' || edge.direction !== 'reverse') adjacency.get(edge.from)?.push([edge.to,edge])
    if (mode === 'all' || edge.direction !== 'forward') adjacency.get(edge.to)?.push([edge.from,edge])
  }
  const seen = new Map([[start,null]]), queue = [[start,0]]
  for (let i=0;i<queue.length;i++) {
    const [id,level] = queue[i]
    if (id === end) {
      const path = []
      for (let current=end;current!==start;) {
        const hop = seen.get(current)
        path.unshift({from:hop.prev,to:current,edge:hop.edge})
        current=hop.prev
      }
      return path
    }
    if (level >= depth) continue
    for (const [next,edge] of adjacency.get(id) || []) {
      if (seen.has(next)) continue
      seen.set(next,{prev:id,edge})
      queue.push([next,level+1])
    }
  }
  return null
}

export async function worldSourceText(book, id) {
  let offset = 0, text = '', expected, signature
  do {
    const params = new URLSearchParams({book:book.id,op:'entry',id,offset})
    const response = await fetch('/api/worldbook?' + params, {signal:AbortSignal.timeout(30000)})
    if (!response.ok || response.redirected) throw Error('读取原件失败，请确认书库已同步并重新打开条目。')
    const page = await response.json()
    if (typeof page.body !== 'string' || page.offset !== offset || (expected !== undefined && (expected !== page.length || signature !== page.source?.textSha256))) throw Error('原件在读取期间发生了变化，请重新预览。')
    expected = page.length
    signature = page.source?.textSha256
    text += page.body
    if (page.nextOffset != null && page.nextOffset <= offset) throw Error('原件分页无效。')
    offset = page.nextOffset
  } while (offset != null)
  if (text.length !== expected) throw Error('原件读取不完整。')
  return text
}

export function attachCanvasDesk(host, book, ui) {
  host.onclick = event => {
    const button = event.target.closest('[data-desk]')
    if (button) openDesk(book, ui, button.dataset.desk)
  }
}

export function openVolumeArc(book, ui, initial={}) {
  const {dialog,showDialog,closeButton,field}=ui
  const volumes=book.records.plots.filter(p=>p.kind==='volume'), people=arcPeople(book), chapters=timeline(book)
  let volume=initial.volumeId ?? (initial.characterId ? '*' : book.chapters.find(c=>c.id===book.activeChapter)?.scene.volume ?? volumes[0]?.id ?? '')
  let person=initial.characterId || '', order='narrative', page=0
  const pick=(title,name,choices,value)=>`<label class="field">${esc(title)}<select name="${name}">${choices.map(([id,label])=>`<option value="${esc(id)}"${id===value?' selected':''}>${esc(label)}</option>`).join('')}</select></label>`
  const volChoices=[['*','全书'],...volumes.map(v=>[v.id,v.title]),['','未分卷']]
  const occurrenceNames={idea:'构思中',planned:'尚未发生',occurred:'剧情已发生',discarded:'已废弃'}
  function show() {
    showDialog('卷内人物经历',`<div class="arc-filters">${pick('分卷','volume',volChoices,volume)}${pick('人物','person',[['','全部人物'],...people],person)}${pick('排序','order',[['narrative','叙述顺序'],['story','故事时间']],order)}</div>
      <div data-arc-results></div><details class="arc-unrecorded" hidden><summary></summary><div></div></details>`,`${closeButton}${btn('new-beat','记录人物经历')}`)
    const fields=dialog.querySelector('form').elements
    const out=dialog.querySelector('[data-arc-results]')
    const unrecorded=dialog.querySelector('.arc-unrecorded')
    function showUnrecorded(items) {
      const recorded=new Set(items.map(item=>item.chapterId))
      const drafts=chapters.filter(ch=>(volume==='*'||ch.scene.volume===volume) && ch.manuscript.trim() && !recorded.has(ch.id))
      unrecorded.hidden=!drafts.length
      if(!drafts.length) return
      unrecorded.querySelector('summary').textContent='可补录的章节 · '+drafts.length+' 章'
      const body=unrecorded.querySelector('div'), count=12
      const message=person?`这些章节还没有「${people.get(person)}」的经历记录，是否出场需核对正文。`:'这些章节已有正文，还没有人物经历记录。'
      function list(start) {
        const links=drafts.slice(start,start+count).map(ch=>btn('read-draft',ch.title,ch.id)).join('')
        const pages=drafts.length>count?`<div class="review-pages">${start?btn('draft-prev','上一组章节'):''}<span>${start+1}–${Math.min(start+count,drafts.length)} / ${drafts.length} 章</span>${start+count<drafts.length?btn('draft-next','下一组章节'):''}</div>`:''
        body.innerHTML=`<p>${esc(message)}</p><div class="arc-links" aria-label="打开章节正文">${links}</div>${pages}<p>可在已连接的 ChatGPT 或 Codex 中请 AI 核对这些章节，引用正文，区分明示行动与推测动机，将经历列为待确认提案。</p>`
        body.onclick=e=>{
          const b=e.target.closest('[data-desk]')
          if(!b) return
          if(b.dataset.desk==='read-draft') {dialog.close();ui.openPassage(b.dataset.id);return}
          if(!['draft-prev','draft-next'].includes(b.dataset.desk)) return
          list(start+(b.dataset.desk==='draft-next'?count:-count))
          body.querySelector('[data-desk=read-draft]')?.focus()
        }
      }
      list(0)
    }
    function draw() {
      const items=volumeArc(book,{volumeId:volume==='*'?undefined:volume,characterId:person,arcOrder:order})
      const current=items.slice(page*24,(page+1)*24)
      const groups=new Map()
      for(const entry of current) {
        const key=JSON.stringify([entry.volumeId,entry.characterId])
        if (!groups.has(key)) groups.set(key,[])
        groups.get(key).push(entry)
      }
      function row(item) {
        const index=current.indexOf(item)
        const date=[item.storyOrder!=null?'故事顺序 '+item.storyOrder:order==='story'?'故事时间未标':'',item.narrativeOrder!=null?'叙述顺序 '+item.narrativeOrder:''].filter(Boolean)
        const state=[item.status==='proposed'?'待确认提案':item.status==='plan'?'计划':item.source.type==='characters'?'生效阶段':'作者已确认',occurrenceNames[item.occurrence]].filter(Boolean)
        const body=Object.entries(arcLabels).filter(([key])=>item[key]).map(([key,name])=>`<div><dt>${name}</dt><dd>${esc(item[key])}</dd></div>`).join('')
        const previous=items.findLastIndex((entry,i)=>i<page*24+index && entry.characterId===item.characterId)
        const next=items.findIndex((entry,i)=>i>page*24+index && entry.characterId===item.characterId)
        return `<article class="arc-beat" data-arc-index="${index}" tabindex="-1"><header><strong>${esc(item.chapterTitle)}</strong><small>${esc([...date,...state].join(' · '))}</small></header>
          ${body?`<dl>${body}</dl>`:''}${item.note?`<p class="arc-note">${esc(item.note)}</p>`:''}
          <div class="arc-links">${btn('arc-edit',item.source.type==='characters'?'编辑阶段':'编辑经历',index)}${item.source.type==='characters'?'':btn('arc-locate',item.source.type==='edge'?'定位关联':'定位原卡',index)}${btn('arc-chapter','打开章节',index)}${previous>=0?btn('arc-step','上一段',previous):''}${next>=0?btn('arc-step','下一段',next):''}</div></article>`
      }
      out.innerHTML=current.length ? [...groups.values()].map(group=>`<section class="arc-person"><h3>${esc(group[0].characterTitle)}<small>${esc(group[0].volumeTitle)}</small></h3>${group.map(row).join('')}</section>`).join('') : empty('这一区间暂无可归属到人物的记录。连接人物与章节、在关联里写行动卡，或直接记录一条经历。')
      if(items.length>24) out.innerHTML+=`<div class="review-pages">${page?btn('arc-prev','上一页'):''}<span>第 ${page+1} / ${Math.ceil(items.length/24)} 页 · ${items.length} 条</span>${(page+1)*24<items.length?btn('arc-next','下一页'):''}</div>`
      showUnrecorded(items)
      out.onclick=e=>{
        const b=e.target.closest('[data-desk]')
        if(!b) return
        const item=current[Number(b.dataset.id)]
        if(b.dataset.desk==='arc-step') {
          const index=Number(b.dataset.id)
          page=Math.floor(index/24)
          draw()
          const target=out.querySelector('[data-arc-index="'+index%24+'"]')
          target?.focus({preventScroll:true});target?.scrollIntoView({block:'center'})
          return
        }
        if(b.dataset.desk==='arc-prev') {page--;draw();out.scrollIntoView({block:'start'})}
        if(b.dataset.desk==='arc-next') {page++;draw();out.scrollIntoView({block:'start'})}
        if(b.dataset.desk==='arc-chapter') {dialog.close();ui.openPassage(item.chapterId)}
        if(b.dataset.desk==='arc-locate') {dialog.close();ui.focus(item.id)}
        if(b.dataset.desk==='arc-edit') {
          if(item.source.type==='characters') {dialog.close();ui.openSource(item.source)}
          else edit(item)
        }
      }
    }
    dialog.querySelector('[data-desk=new-beat]').onclick=()=>edit()
    for(const name of ['volume','person','order']) fields[name].onchange=()=>{
      volume=fields.volume.value;person=fields.person.value;order=fields.order.value;page=0;draw()
    }
    draw()
  }
  function edit(item) {
    const choices=chapters.filter(ch=>volume==='*'||ch.scene.volume===volume)
    if(!choices.length||!people.size) return ui.notify('请先在本卷添加章节，并创建至少一位人物。')
    const who=item?.characterId||person||people.keys().next().value
    const chapterId=item?.chapterId||choices.find(ch=>ch.id===book.activeChapter)?.id||choices[0].id
    const location=item ? `<p class="dialog-book">${esc(item.characterTitle)} · ${esc(item.chapterTitle)}</p>` : `<div class="form-grid">${pick('人物','actor',[...people],who)}${pick('所属章节','chapter',choices.map(ch=>[ch.id,ch.title]),chapterId)}</div>`
    const object=item && [...book.canvas.nodes,...book.canvas.edges].find(obj=>obj.id===item.id)
    showDialog(item?'编辑人物经历':'记录人物经历',location+`<div class="form-grid">${Object.entries(arcLabels).map(([key,name])=>field(name,key,item?.[key]||'',{type:'textarea',rows:2,wide:true})).join('')}
      ${pick('记录状态','status',Object.entries(stateName),object?.status||'plan')}
      ${pick('故事进度','occurrence',[['','未指定'],...Object.entries(occurrenceNames)],object?.timing?.occurrence||'')}</div>`,
      btn('arc-back','返回汇总')+submit('保存经历'),form=>{
        try {
          saveArcBeat(book,{...Object.fromEntries(form),id:item?.id,characterId:item?who:form.get('actor'),chapterId:item?chapterId:form.get('chapter')})
          ui.save('人物经历已保存。')
          show()
        } catch(err) { ui.notify(err.message) }
      })
    dialog.querySelector('[data-desk=arc-back]').onclick=show
  }
  show()
}

export function openDesk(book, ui, command, initial = {}) {
  const {showDialog, dialog, field, closeButton, save, notify, focus, selection} = ui
  const {nodes,edges} = graph(book)
  const nodeMap = new Map(nodes.map(item => [item.id,item]))
  const all = new Map([...nodes,...edges].map(item => [item.id,item]))
  const selections = () => Array.from(selection() || [])
  const finish = message => { dialog.close(); save(message) }
  const show = (title, body, footer = '', cb) => showDialog(title,body,footer,cb && (async form => {
    const current = dialog.querySelector('[type=submit]')
    if (current) current.disabled = true
    try { await cb(form) } catch (err) { notify(err.message) }
    finally { if (current) current.disabled = false }
  }))
  const wire = (action, fn) => dialog.querySelectorAll(`button[data-desk="${action}"]`).forEach(b => b.onclick = () => fn(b.dataset.id))
  const focusButtons = () => wire('locate', id => {dialog.close();focus(id)})
  const choose = (label,name,rows) => `<label class="field">${esc(label)}<select name="${name}">${options(rows)}</select></label>`
  const list = (items, describe) => `<ul class="desk-list">${items.map(item => `<li>${describe(item)}</li>`).join('')}</ul>`

  function matrix() {
    const chapters = timeline(book)
    const rows = chapterMatrix(book)
    const volumes = book.records.plots.filter(p => p.kind === 'volume')
    show('章节矩阵', `<div class="form-grid">${choose('分卷','volume',[['','全部分卷'],...volumes.map(v=>[v.id,v.title])])}${choose('对象','lane',[['','全部对象'],['characters','人物'],['plot','剧情与支线'],['world','世界对象']])}${choose('显示','evidence',[['','全部记录'],['edge','明确关联'],['mention','正文提及'],['node','计划与章内资料'],['source','阶段或剧情资料']])}</div><div class="desk-table" data-matrix-results></div>`,closeButton+btn('volume-arc','卷内人物经历'))
    const form=dialog.querySelector('form')
    wire('volume-arc',()=>openVolumeArc(book,ui,{volumeId:form.elements.volume.value||'*'}))
    let rowPage=0, columnPage=0
    function draw() {
      const {volume,lane,evidence}=Object.fromEntries(new FormData(form))
      const allCols=chapters.filter(c=>!volume || c.scene.volume===volume)
      const allRows=rows.filter(r=>(!lane || (lane==='characters'?r.node.source?.type==='characters'||r.node.kind==='人物':r.node.lane===lane)) &&
        (!evidence || allCols.some(c=>r.cells.get(c.id)?.some(hit=>hit.cellType===evidence))))
      const cols=allCols.slice(columnPage*12,(columnPage+1)*12)
      const visible=allRows.slice(rowPage*40,(rowPage+1)*40)
      const result=dialog.querySelector('[data-matrix-results]')
      if (!visible.length || !cols.length) {result.innerHTML=empty('当前范围没有对应的章节或对象。');return}
      const targets=[]
      function target(label,hit) {const i=targets.push(hit)-1;return btn('matrix-jump',label,i)}
      const cell = (r,c)=>(r.cells.get(c.id)||[]).filter(h=>!evidence||h.cellType===evidence).map(h=>target(h.label||'关联',h)).join('')||'—'
      const pages=(rowPage?btn('rows-prev','上一组对象'):'')+(allRows.length>(rowPage+1)*40?btn('rows-next','下一组对象'):'')+
        (columnPage?btn('cols-prev','前十二章'):'')+(allCols.length>(columnPage+1)*12?btn('cols-next','后十二章'):'')
      result.innerHTML=`<p class="canvas-desk-empty">${allRows.length} 个对象 · ${allCols.length} 章</p>${pages}<table><thead><tr><th scope="col">对象</th>${cols.map(c=>`<th scope="col">${esc(c.title)}</th>`).join('')}</tr></thead><tbody>${visible.map(r=>`<tr><th scope="row">${target(r.node.title,r.recordOnly?{cellType:'source',source:r.node.source}:{cellType:'node',id:r.node.id})}</th>${cols.map(c=>`<td>${cell(r,c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`
      wire('matrix-jump',i=>{
        const hit=targets[Number(i)]
        dialog.close()
        if (hit.cellType==='mention') ui.openPassage(hit.id,hit.start,hit.end)
        else if (hit.cellType==='source') ui.openSource(hit.source)
        else focus(hit.id)
      })
      wire('rows-prev',()=>{rowPage--;draw()});wire('rows-next',()=>{rowPage++;draw()})
      wire('cols-prev',()=>{columnPage--;draw()});wire('cols-next',()=>{columnPage++;draw()})
    }
    form.onchange=()=>{rowPage=0;columnPage=0;draw()};draw()
  }

  function paths() {
    if (!nodes.length) return show('关联检索',empty('添加卡片并建立关联后，可以查找直接引用和多级路径。'),closeButton)
    const choices = nodes.map(n=>[n.id,n.title])
    const labels = [...new Set(edges.map(e=>e.label).filter(Boolean))]
    show('关联检索', `<div class="form-grid">${choose('从卡片出发','from',choices)}${choose('目标卡片','to',[['','全部直接关联'],...choices])}${choose('关系方向','direction',[['all','双向查找'],['directed','沿关系方向']])}${choose('关系名','label',[['','所有关系'],...labels.map(v=>[v,v])])}${choose('最大深度','depth',[[1,'一层'],[2,'两层'],[3,'三层'],[5,'五层'],[8,'八层']])}</div>
    <details><summary>时间、生效范围与来源</summary><div class="form-grid">
      ${choose('生效至章节','activeAt',[['','不限章节'],...timeline(book).map(c=>[c.id,c.title])])}${choose('知情范围','knowledge',[['','不限范围'],['character','人物知情'],['reader','读者获知'],['world','世界资料']])}
      ${choose('资料来源','sourceType',[['','全部来源'],['canvas','画布原创'],...Object.entries(kindName)])}${choose('时间轴','timeAxis',[['storyOrder','故事顺序'],['narrativeOrder','叙述顺序']])}
      <label class="field">起始顺序<input type="number" min="1" name="minOrder"></label><label class="field">截至顺序<input type="number" min="1" name="maxOrder"></label></div></details><div data-path-result></div>`, closeButton)
    const fields=dialog.querySelector('form')
    fields.elements.from.value=selections().find(id=>nodeMap.has(id)) || nodes[0].id
    fields.elements.depth.value='3'
    function draw() {
      const filters=Object.fromEntries(new FormData(fields))
      const {from,to,direction,depth,label}=filters
      const visible=filterCanvasRelations(book,{nodes,edges},filters)
      const matched=to ? canvasPath({nodes,edges:visible},from,to,Number(depth),direction,label) : visible.filter(e=>(e.from===from||e.to===from)&&(!label || label===e.label)&&
        (direction==='all'||e.direction==='both'||e.direction==='none'||(e.from===from ? e.direction==='forward':e.direction==='reverse'))).map(edge=>({edge,from,to:edge.from===from?edge.to:edge.from}))
      dialog.querySelector('[data-path-result]').innerHTML=matched?.length ? list(matched, p=>`${btn('locate',nodeMap.get(p.from).title,p.from)} ${btn('locate',p.edge.label,p.edge.id)} ${btn('locate',nodeMap.get(p.to).title,p.to)} <small>${esc(stateName[p.edge.status])}</small>`) : empty(from===to?'起点与终点相同。':'在所选范围内没有找到已记录的关系。')
      focusButtons()
    }
    fields.onchange=draw;draw()
  }

  function timing() {
    if (!all.size) return show('阶段与顺序',empty('添加卡片或连线后，可指定生效章节和叙述顺序。'),closeButton)
    const chapters=timeline(book)
    show('阶段与顺序',`${choose('卡片或关系','item',[...all].map(([id,v])=>[id,itemName(v,nodeMap)]))}<p class="canvas-desk-empty" data-chapter-clock hidden>这张卡代表整章。为倒叙涉及的章节都填写故事顺序，人物与世界阶段会按这个顺序生效。读者知识按正文叙述顺序判断。</p><div class="form-grid">
      ${choose('开始生效的章节','chapterId',[['','未限定章节'],...chapters.map(c=>[c.id,c.title])])}
      ${choose('在故事中是否已发生','occurrence',[['','未指定'],['idea','构思中'],['planned','已计划，尚未发生'],['occurred','已经发生'],['discarded','已废弃']])}
      ${choose('信息属于谁','knowledge',[['','未指定'],['world','世界事实'],['character','人物知情'],['reader','读者获知']])}
      ${field('知情人物','holder','')}${field('故事发生顺序','storyOrder','',{type:'number',min:1})}${field('正文叙述顺序','narrativeOrder','',{type:'number',min:1})}
      </div>`,closeButton+submit('保存阶段'), form=>{
      const id=form.get('item'),data={}
      for (const k of ['chapterId','occurrence','knowledge','holder','storyOrder','narrativeOrder']) if (form.get(k)) data[k]=k.endsWith('Order')?Number(form.get(k)):form.get(k).trim()
      if (data.knowledge!=='character') delete data.holder
      applyCanvas(book,[{op:nodeMap.has(id)?'upsert_node':'upsert_edge',id,timing:data}])
      finish('阶段与顺序已保存。')
    })
    const fields=dialog.querySelector('form').elements
    const target = fields.namedItem('item')
    target.value=selections().find(id=>all.has(id))||[...all.keys()][0]
    function draw() {
      const t=all.get(target.value)?.timing||{}
      dialog.querySelector('[data-chapter-clock]').hidden=all.get(target.value)?.source?.type!=='chapters'
      for(const k of ['chapterId','occurrence','knowledge','holder','storyOrder','narrativeOrder']) fields[k].value=t[k]??''
      fields.holder.closest('label').hidden=fields.knowledge.value!=='character'
    }
    target.onchange=draw
    fields.knowledge.onchange=()=>fields.holder.closest('label').hidden=fields.knowledge.value!=='character'
    draw()
  }

  function audit() {
    const labels={conflict:'已发现冲突',missing:'资料不足',check:'需要核对',suggestion:'创作建议',exception:'作者保留的例外'}
    const stages=[['before','创作前'],['after','创作后'],['impact','修改影响'],['global','全书复核']]
    show('创作检查',`<div class="form-grid">${choose('检查环节','mode',stages)}${choose('章节','chapter',timeline(book).map(c=>[c.id,c.title]))}${choose('检查对象','item',[['','请选择'],...[...all].map(([id,v])=>[id,itemName(v,nodeMap)])])}</div><div data-audit-result aria-live="polite"></div>`,closeButton)
    const form=dialog.querySelector('form')
    const mode=form.elements.mode,chapter=form.elements.chapter,item=form.elements.namedItem('item')
    if(book.activeChapter)chapter.value=book.activeChapter
    if(!chapter.value)mode.value='global'
    item.value=selections().find(id=>all.has(id))||''
    function draw() {
      const out=dialog.querySelector('[data-audit-result]')
      item.closest('label').hidden=mode.value!=='impact'
      chapter.closest('label').hidden=mode.value==='global'
      if(mode.value==='impact'&&!item.value){out.innerHTML=empty('选定一张卡片或一条关系，查看依赖它的内容。');return}
      if(['before','after'].includes(mode.value)&&!chapter.value){out.innerHTML=empty('创建章节后可检查章节写作。');return}
      const notes=reviewNarrative(book,{mode:mode.value,chapterId:mode.value!=='global'&&chapter.value?chapter.value:undefined,nodeId:mode.value==='impact'?item.value:undefined})
      out.innerHTML=notes.length?list(notes,(row)=>{
        const i=notes.indexOf(row)
        return `<strong>${esc(labels[row.type]||row.type)}</strong> · ${esc(row.message)}<p>${esc(row.evidence||'')}</p>${row.id && all.has(row.id)?btn('locate','定位画布',row.id):''}${row.source?btn('source','打开资料',String(i)):''}${row.chapterId?btn('passage','查看章节',String(i)):''}${row.exceptionReason?`<p>保留理由 · ${esc(row.exceptionReason)}</p>`:''}${btn('exception',row.type==='exception'?'撤销例外':'保留为作者例外',String(i))}`
      }):empty('本次规则检查没有发现需要核对的内容。')
      focusButtons()
      wire('source',i=>{dialog.close();ui.openSource(notes[Number(i)].source)})
      wire('passage',i=>{const row=notes[Number(i)];dialog.close();ui.openPassage(row.chapterId,row.start,row.end)})
      wire('exception',i=>{
        const row=notes[Number(i)]
        if(row.type==='exception'){setNarrativeException(book,row.key,'');ui.persist('已撤销作者例外。');draw();return}
        show('保留为作者例外',`<p>${esc(row.message)}</p>${field('保留的理由','reason','',{type:'textarea',required:true})}`,closeButton+submit('保存例外'),f=>{setNarrativeException(book,row.key,f.get('reason'));finish('已保存作者例外。')})
      })
    }
    form.onchange=draw;draw()
  }

  function history() {
    show('作品版本',`<p>保存画布、目录、章纲、正文、书内资料、阶段和图文对应记录。新版本也记录当时启用的导入原件，恢复时可一并切换。</p>${field('版本名称','name','',{required:true,placeholder:'例如 第一卷定稿前'})}
      ${book.canvasHistory?.length ? list(book.canvasHistory,v=>`<strong>${esc(v.title)}</strong> <small>${v.writing?.worldbookVersion?'作品与原件版本':v.writing?'旧作品版本 · 无原件记录':'旧版画布快照'} · ${esc(new Date(v.at).toLocaleString('zh-CN'))}${ui.pendingVersion?.(v.id)?' · 本机待上传':''}</small> ${btn('diff','查看差异',v.id)}`):empty('尚未保存命名版本。')}`,closeButton+submit('保存作品版本'),f=>{createCanvasSnapshot(book,f.get('name'),ui.checkBookVersion);finish('作品版本已建立，正在保存。')})
    wire('diff',id=>{
      const snapshot=book.canvasHistory.find(v=>v.id===id)
      const saved=new Map([...snapshot.canvas.nodes,...snapshot.canvas.edges].map(v=>[v.id,v]))
      const savedNodes=new Map(snapshot.canvas.nodes.map(v=>[v.id,v]))
      const diff=diffCanvasSnapshot(book,id), lines=[]
      for (const type of ['nodes','edges']) {
        const n=type==='nodes'?'卡片':'关系'
        for(const key of diff[type].added) lines.push(`恢复${n}「${itemName(saved.get(key),savedNodes)}」`)
        for(const key of diff[type].removed) lines.push(`移出${n}「${itemName(all.get(key),nodeMap)}」`)
        for(const change of diff[type].changed) lines.push(`调整${n}「${itemName(all.get(change.id),nodeMap)}」的${change.fields.map(f=>fieldNames[f]||f).join('、')}`)
      }
      for (const label of diff.writing) lines.push(snapshot.writing?'还原'+label:label)
      const scope=(ui.pendingVersion?.(id)?'本机待上传。可在此设备查看、恢复或导出，云端腾出空间后会自动补传。':'')+(snapshot.writing?'此版本包含画布和写作资料。':'旧版快照仅记录画布。')
      const fieldLabel={manuscript:'正文',scene:'章纲与场景',muted:'本章排除项',suggestion:'待审正文',target:'待审选段',queuedReviews:'其余待审稿',detachedReview:'导入的待审稿',...fieldNames}
      const details=diff.details.map(d=>`<details class="desk-change"><summary>${esc(d.title)} · ${esc(fieldLabel[d.field]||d.field)}</summary><small>当前</small><pre>${esc(d.before||'（空）')}</pre><small>恢复后</small><pre>${esc(d.after||'（空）')}</pre></details>`).join('')
      show('版本差异',`<p>${scope}恢复「${esc(snapshot.title)}」前会自动保存当前作品版本。</p>${lines.length?list(lines,esc):empty('所选范围与当前版本相同。')}${details}`,btn('drop','移除此版本')+closeButton+(lines.length?submit('恢复此版本'):''),()=>{restoreCanvasSnapshot(book,id,ui.checkBookVersion);finish('已恢复所选版本。')})
      wire('drop',()=>show('移除命名版本',`<p>移除「${esc(snapshot.title)}」的保存记录，当前编辑中的画布将继续保留。</p>`,closeButton+submit('确认移除版本'),()=>{removeCanvasSnapshot(book,id);finish('已移除命名版本。')}))
    })
  }

  // Each conversion is reviewed before it touches either text or graph.
  function textMenu() {
    show('文字互转',`<div class="left-actions">${btn('from','从世界书或大纲生成画布')}${btn('to','从画布生成世界书或章节')}</div>`,closeButton)
    wire('from',fromSource);wire('to',toSource)
  }
  async function review(preview, afterApply) {
    const rows=preview.items
    const labels={add:'新增',update:'更新',keep:'已同步',conflict:'有差异',orphan:'原对应项已变化'}
    const display=rows.map((r,i)=>`<details class="desk-change"><summary>${esc(labels[r.action]||r.action)} · ${esc(r.title||preview.title)}</summary>
      ${r.reason?`<p>${esc(r.reason)}</p>`:''}${r.before?`<small>当前内容</small><pre>${esc(r.before)}</pre>`:''}<small>转换预览</small><pre>${esc(r.after||'')}</pre></details>
      ${['keep','orphan'].includes(r.action)?'':`<label class="desk-check"><input type="checkbox" name="accept" value="${i}" ${r.action==='conflict'?'':'checked'}>${r.action==='conflict'?'采用此项覆盖差异':'采用此项'}</label>`}`).join('')
    const help = preview.type==='chapters' ? '此处核对章纲。进入写作区后，可让已连接的 AI 按章纲起草正文并回传待审稿。' : preview.kind==='export' ? '新建资料默认暂停加载，可在本书资料中启用。' : ''
    show('核对文字与卡片',`<p>${esc(preview.title)}</p>${help?`<p>${esc(help)}</p>`:''}${display}${preview.needsFactConfirmation?`<label class="desk-check"><input type="checkbox" name="facts">确认所选设定可写入基础资料</label>`:''}`,closeButton+submit('应用所选变更'),async form=>{
      const accepted=new Set(form.getAll('accept').map(Number))
      const skipKeys=rows.filter((r,i)=>!accepted.has(i)&&r.action!=='keep').map(r=>r.key)
      const overwriteKeys=rows.filter((r,i)=>r.action==='conflict'&&accepted.has(i)).map(r=>r.key)
      const result=await applyCanvasText(book,preview,{skipKeys,overwriteKeys,confirmFacts:form.has('facts')})
      finish(result.changed?'文字与画布已更新。':'对应内容已核对。')
      if (afterApply && (result.changed || rows.every(row=>row.action==='keep'))) afterApply(result)
    })
  }
  async function fromEntry(source) {
    show('从文字生成画布', '<p role="status">正在读取原文并整理卡片…</p>', closeButton)
    const loading = dialog.querySelector('[role=status]')
    try {
      const text=source.type==='world_sources'?await worldSourceText(book,source.id):undefined
      const preview=await previewTextToCanvas(book,{source:{type:source.type,id:source.id},title:source.title,text})
      if (dialog.open && loading.isConnected) await review(preview,result=>{ if (result.rootId || preview.rootId) ui.focus(result.rootId || preview.rootId) })
    } catch (error) {
      if (dialog.open && loading.isConnected) loading.textContent=error.message
    }
  }
  function fromSource() {
    const sources=canvasSources(book)
    const archives=new Map(nodes.filter(n=>n.source?.type==='world_sources').map(n=>[n.source.id,{...n.source,title:n.title}]))
    sources.push(...archives.values())
    if (!sources.length) return show('从文字生成卡片',empty('可先在书内添加大纲、角色或世界书，也可以从「全量世界书与原文」引用原件到画布。'),closeButton)
    const preferred=nodes.find(n=>selections().includes(n.id)&&n.source)?.source
    const pairs=sources.map((s,i)=>[i,`${kindName[s.type]} · ${s.title}`])
    show('从文字生成卡片',choose('文字来源','source',pairs),closeButton+submit('预览拆分'),async form=>{
      const s=sources[Number(form.get('source'))]
      await fromEntry(s)
    })
    if(preferred) {const idx=sources.findIndex(s=>s.type===preferred.type&&s.id===preferred.id);if(idx>=0)dialog.querySelector('[name=source]').value=String(idx)}
  }
  function toSource() {
    if (!nodes.length) return show('将卡片整理为条目',empty('先在画布上创建或引用卡片。'),closeButton)
    const selected=new Set(initial.ids || selections()), types=[['world','世界书条目'],['chapters','章节与章纲'],['plots','剧情大纲'],['characters','角色卡']]
    const volumes=book.records.plots.filter(item=>item.kind==='volume')
    show('从画布生成文字',`<div class="form-grid">${choose('整理到','type',types)}${choose('目标','target',[['','创建或更新已关联条目']])}${choose('新建大纲层级','plotKind',[['story','全书大纲'],['volume','分卷大纲'],['event','事件情节']])}${field('标题','title','')}${choose('新章所属分卷','volume',[['','未分卷'],...volumes.map(item=>[item.id,item.title])])}</div>
      <label class="desk-check"><input type="checkbox" name="includeDescendants" checked>包含整个模块（子卡、孙卡和关联子画布）</label>
      ${nodes.map(n=>`<label class="desk-check"><input type="checkbox" name="node" value="${esc(n.id)}" ${selected.has(n.id)?'checked':''}>${esc(n.title)} · ${esc(stateName[n.status])}</label>`).join('')}`,closeButton+submit('预览文字'),async f=>{
      if(!f.getAll('node').length) throw Error('至少选择一张卡片。')
      const type=f.get('type')
      const createChapter=type==='chapters' && !f.get('target')
      const p=await previewCanvasToText(book,{nodeIds:f.getAll('node'),includeDescendants:f.has('includeDescendants'),type,recordId:f.get('target')||undefined,title:f.get('title').trim()||undefined,createChapter,volumeId:createChapter?f.get('volume'):'',plotKind:type==='plots'?f.get('plotKind'):undefined,readOriginal:id=>worldSourceText(book,id)})
      await review(p,type==='chapters' ? result=>ui.writeChapter(result.recordId) : undefined)
    })
    const select=dialog.querySelector('[name=type]'), target=dialog.querySelector('[name=target]')
    const kind=dialog.querySelector('[name=plotKind]'), title=dialog.querySelector('[name=title]')
    const volume=dialog.querySelector('[name=volume]')
    function destination(){
      const newChapter=select.value==='chapters' && !target.value
      kind.closest('label').hidden=select.value!=='plots'||!!target.value
      title.closest('label').hidden=select.value==='chapters' && !newChapter
      title.required=newChapter
      volume.closest('label').hidden=!newChapter
    }
    function change(){
      target.innerHTML=options(select.value==='chapters'?[['','创建新章节'],...timeline(book).map(v=>[v.id,v.title])]:[['','创建或更新已关联条目'],...book.records[select.value].map(v=>[v.id,v.title])])
      if(select.value==='chapters') volume.value=book.project.volume || ''
      destination()
    }
    if(initial.type) select.value=initial.type
    target.onchange=destination;select.onchange=change;change()
  }
  const actions={text:textMenu,matrix,path:paths,timing,audit,history}
  if(command==='from-entry') return fromEntry(initial)
  if(command==='to-entry') return toSource()
  actions[command]?.()
}
