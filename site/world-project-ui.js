import { applyCanvas } from './canvas-model.js'
import { previewCanvasToText } from './canvas-text.js'
import { mountWorldDesign, hasWorldDesignDraft, focusWorldDesignSkill } from './world-design.js'
import {openWorldBranch,openWorldSharing,citationLink,openWorldRelation,worldRelationQueue,relationEdgeId,locateWorldEvidence,openWorldSnapshot,openBookUses,openDesignEvidence} from './world-reference-ui.js'
import { canvasPanel, mountCanvas, focusCanvasItem } from './canvas-ui.js'
import {worldLocations,worldStudioSources,searchWorldProject,worldDerivedRecords,worldRelationEdge} from './world-navigation.js'

const endpoint = '/api/world-projects'
const statusNames = { tentative:'暂定', confirmed:'已确认', candidate:'备选', deprecated:'已弃用' }
const natureNames = { fact:'客观事实', belief:'人物认知', record:'文献记载', legend:'传说', hypothesis:'推测' }
const reviewNames = { pending:'待审', approved:'已采纳', rejected:'已搁置' }
const entryFields = {title:'标题', body:'条目全文', category:'分类', status:'设定状态', nature:'信息性质', scope:'适用范围', time:'生效时期', knowledge:'知情范围', source:'资料依据',aliases:'别名',loadRule:'章前激活方式',activation:'原件激活条件',citation:'章节原句'}
const topicFields = {title:'议题名称', question:'想解决的问题', constraints:'已知约束', options:'备选方向', decisions:'已作决定', rejected:'放弃的方向及原因', openQuestions:'仍待解决',entryIds:'相关条目'}
const tabs = {entries:'世界书', canvas:'世界画布', topics:'构思议题', design:'专精委托', proposals:'提案审核', versions:'版本'}
const esc = v => String(v ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c])
const stamp = v => JSON.stringify(v)
const date = v => {
  const d=new Date(v)
  return v && Number.isFinite(d.getTime()) ? d.toLocaleString('zh-CN',{year:'numeric',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}) : ''
}
const find = (rows,id) => rows.find(x=>x.id===id)
const action = (key,label,id='',style='outline') => `<button type="button" class="btn ${style}" data-wp="${key}" data-id="${esc(id)}">${esc(label)}</button>`
const badge = value => `<span class="wp-badge">${esc(value)}</span>`
const empty = (title,description='') => `<div class="wp-empty"><h3>${esc(title)}</h3>${description?`<p>${esc(description)}</p>`:''}</div>`
const heading = (title,controls='') => `<div class="wp-heading"><h2>${esc(title)}</h2><div class="wp-actions">${controls}</div></div>`
const textField = (name,label,value='',props={}) => {
  const attrs=`name="${name}" ${props.required?'required':''} ${props.max?`maxlength="${props.max}"`:''} ${props.hint?`placeholder="${esc(props.hint)}"`:''}`
  const control=props.rows?`<textarea ${attrs} rows="${props.rows}">${esc(value)}</textarea>`:
    props.options?`<select ${attrs}>${Object.entries(props.options).map(([k,v])=>`<option value="${esc(k)}" ${k===value?'selected':''}>${esc(v)}</option>`).join('')}</select>`:
    `<input ${attrs} value="${esc(value)}">`
  return `<label class="wp-field"><span>${esc(label)}</span>${control}</label>`
}
const primarySubmit = label => `<button type="submit" class="btn primary">${esc(label)}</button>`
const projects = new Map()
let active = null
const shelf = {list:null,creating:false,title:'',busy:false,message:'',error:'',loading:false}
function projectState(id){
  if(!projects.has(id)) projects.set(id,{id,data:null,tab:'entries',entry:'',topic:'',proposal:'',draft:null,canvasDraft:null,focus:'',query:'',busy:false,loading:false,message:'',error:'',snapshotTitle:'',version:null})
  return projects.get(id)
}
const live = view => active===view && view.host.isConnected
const hasDraft = state => Boolean(state.draft?.dirty || state.canvasDraft || state.snapshotTitle?.trim() || hasWorldDesignDraft(state.id))
export function worldProjectsCanLeave(){
  if(!active || !live(active))return true
  const s=active.state
  if(s.busy)return window.confirm('保存请求正在处理。仍要离开？')
  return !(active.id?hasDraft(s):s.title.trim()) || window.confirm('还有未保存的修改。离开后可在本次打开的书屋中继续编辑。')
}
if(typeof window!=='undefined') window.addEventListener('beforeunload',event=>{
  if(shelf.title.trim() || shelf.busy || [...projects.values()].some(p=>hasDraft(p)||p.busy)){
    event.preventDefault()
    event.returnValue=''
  }
})

async function api(url=endpoint,payload){
  const headers={'X-World-Canvas-Sources':'1','X-World-Provenance':'1'}
  const res=await fetch(url,payload?{method:'POST',credentials:'same-origin',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(payload)}:{credentials:'same-origin',cache:'no-store',headers})
  const json=await res.json().catch(()=>null)
  if(!res.ok || !json || json.error) {
    const error=new Error((typeof json?.error==='string'?json.error:json?.error?.message) || json?.message || (res.status===401 || res.status===403?'请重新登录书屋后再打开这个项目。':`无法读取或保存世界观（${res.status}）`))
    error.status=res.status
    throw error
  }
  return json
}
const projectURL=(id,params={})=>`${endpoint}?${new URLSearchParams({id,...params})}`
const markError=(state,error)=>{state.error=error.message || '请求失败，请重试。';state.message=''}
function accept(state,data){ state.data=data;state.version=null }
function drawIfCurrent(state){if(active && active.state===state && live(active))paint(active)}
async function reload(view){
  if(!live(view))return
  const s=view.state
  const token=Symbol('world-read');s.request=token;s.loading=true;s.error=''
  paint(view)
  try{
    const data=await api(view.id?projectURL(view.id):endpoint)
    if(s.request!==token)return
    if(view.id)accept(s,data)
    else {
      const rows=new Map(data.projects.map(p=>[p.id,p]))
      let next=data.nextOffset
      while(next!=null){
        const chunk=await api(`${endpoint}?offset=${encodeURIComponent(next)}&limit=100`)
        if(s.request!==token)return
        for(const p of chunk.projects)rows.set(p.id,p)
        if(chunk.nextOffset!=null && chunk.nextOffset<=next)throw new Error('项目目录分页异常，请刷新。')
        next=chunk.nextOffset
      }
      s.list=[...rows.values()]
    }
  }catch(error){
    if(s.request!==token)return
    if(view.id)s.data=null;else s.list=null
    markError(s,error)
  }finally{if(s.request===token){s.loading=false;drawIfCurrent(s)}}
}
function currentDraftBase(s,d){
  if(!s.data)return null
  if(d.kind==='entry')return find(s.data.project.entries,d.value.id)||null
  if(d.kind==='topic')return find(s.data.project.topics,d.value.id)||null
  if(d.kind==='amend')return find(s.data.project.proposals,d.value.amendId)?.entry||null
  if(d.kind==='proposal')return find(s.data.project.entries,d.value.targetId)||null
  return null
}
async function write(view,payload,onSuccess,revision){
  const s=view.state
  if(s.busy||s.loading)return
  s.busy=true;s.error='';s.message=''
  paint(view)
  try{
    const params=view.id?{...payload,projectId:view.id,ifRevision:revision??s.data.project.revision}:payload
    const result=await api(endpoint,params)
    if(view.id)accept(s,result)
    onSuccess(result)
  }catch(error){
    if(error.status===409 && view.id){
      try{accept(s,await api(projectURL(view.id)))}catch(readError){markError(s,readError);return}
      s.error=error.message||'项目已有更新。请查看最新资料并重新确认修改。'
    }else markError(s,error)
  }finally{s.busy=false;drawIfCurrent(s)}
}
const valuesSummary=(f,k,v)=> k==='status'?(f==='proposal'?reviewNames[v]:statusNames[v])||v : k==='nature'?natureNames[v]||v : v
function fieldDifferences(before,after,fields){
  return Object.keys(fields).filter(k=>stamp(before?.[k]??'')!==stamp(after?.[k]??'')).map(key=>({key,label:fields[key],before:before?.[key]??'',after:after?.[key]??''}))
}
function diffFields(before,after,fields=entryFields,project){
  const rows=fieldDifferences(before,after,fields)
  const label=(key,value)=>value&&typeof value==='object'&&!Array.isArray(value)?JSON.stringify(value,null,2):Array.isArray(value)?value.map(id=>find(project?.entries||[],id)?.title||id).join('、'):valuesSummary('',key,value)
  return rows.length?`<div class="wp-diff">${rows.map(r=>`<section><h4>${esc(r.label)}</h4><div><div><small>现有内容</small><pre>${esc(label(r.key,r.before)||'（空）')}</pre></div><div><small>拟用内容</small><pre>${esc(label(r.key,r.after)||'（空）')}</pre></div></div></section>`).join('')}</div>`:empty('内容一致')
}
export function worldVersionChanges(current,saved){
  const groups=[['entries','世界书条目'],['topics','构思议题'],['proposals','提案'],['nodes','画布卡片'],['edges','画布连线']]
  if(current.relationProposals?.length||saved.relationProposals?.length)groups.push(['relationProposals','关系提案'])
  if(current.designSkills?.length||saved.designSkills?.length)groups.push(['designSkills','世界专精 Skill'])
  return groups.map(([key,label])=>{
    const get=project=>['nodes','edges'].includes(key)?project.canvas[key]:project[key]||[]
    const now=new Map(get(current).map(v=>[v.id,v])), old=new Map(get(saved).map(v=>[v.id,v]))
    const changes=[]
    for(const id of new Set([...now.keys(),...old.keys()])){
      const a=now.get(id),b=old.get(id)
      if(stamp(a)===stamp(b))continue
      const r=b||a
      changes.push({id,title:r.title||r.entry?.title||r.relation?.label||r.label||id,kind:!a?'将恢复':!b?'将移除':'有修改',now:a,old:b})
    }
    return {key,label,changes}
  })
}

export function worldProjectsPanel(){return '<section class="wp-studio" data-world-projects aria-label="世界书创作"></section>'}
export function mountWorldProjects(host,{projectId='',navigate}={}){
  if(!host)return
  active?.controller.abort()
  const view={host,id:projectId,navigate,controller:new AbortController(),state:projectId?projectState(projectId):shelf}
  active=view
  const opts={signal:view.controller.signal}
  host.addEventListener('click',e=>onClick(view,e),opts)
  host.addEventListener('submit',e=>onSubmit(view,e),opts)
  host.addEventListener('input',e=>onInput(view,e),opts)
  host.addEventListener('change',e=>onChange(view,e),opts)
  if(view.state.busy || view.state.loading)paint(view)
  else reload(view)
}

const messages = s => `${s.error?`<p class="wp-error" role="alert">${esc(s.error)}</p>`:''}<p class="wp-notice" role="status">${esc(s.busy?'正在保存…':s.message)}</p>`
const selectRow=(key,item,selected,meta)=>`<button type="button" data-wp="${key}" data-id="${esc(item.id)}" class="wp-row" ${selected?'aria-current="true"':''}><strong>${esc(item.title||'未命名')}</strong>${meta?`<small>${esc(meta)}</small>`:''}</button>`
function renderShelf(s){
  const form=`<form class="wp-create" data-wp-form="create">${textField('title','世界观名称',s.title,{required:true,max:200,hint:'为这个世界起一个名字'})}<div class="wp-actions">${primarySubmit('创建世界观')}${action('cancel-create','取消','','plain')}</div></form>`
  const rows=s.list?.map(p=>`<button type="button" class="wp-project" data-wp="project" data-id="${esc(p.id)}"><span class="wp-cover" aria-hidden="true"><span>${esc([...p.title][0]||'世')}</span></span><span><strong>${esc(p.title)}</strong><small>最近更新 ${esc(date(p.updatedAt)||'—')}</small></span><span class="wp-arrow" aria-hidden="true">↗</span></button>`).join('')
  return `<header class="wp-hero"><div><h1>世界书创作</h1><p>从一条规则、一座城或一个未解的问题开始构建世界。</p></div><div class="wp-actions">${action('new-project','新建世界观','','primary')}${action('import','导入项目副本','','plain')}<input type="file" accept="application/json,.json" data-wp-file hidden></div></header>${messages(s)}${s.creating?form:''}${heading('我的世界观')}${s.loading?empty('正在读取项目…'):s.list?rows?`<div class="wp-shelf">${rows}</div>`:empty('还没有世界观项目','新建后可以单独编写条目、梳理关系和保存构思。'):action('reload','重新读取')}`
}
const entryMeta=r=>[r.category,statusNames[r.status]].filter(Boolean).join(' · ')
const topicMeta=r=>r.openQuestions?'有待解决的问题':r.decisions?'已记录决定':'构思中'
function directoryRows(s,type,rows,current){
  const needle=s.query.trim().toLocaleLowerCase()
  const matches=rows.filter(row=>!needle||[row.id,row.title,row.aliases,row.category,row.question,row.body,row.source,row.constraints,row.decisions,row.openQuestions].some(value=>value?.toLocaleLowerCase().includes(needle)))
  return matches.map(row=>selectRow('open-'+type,row,row.id===current,(type==='entry'?entryMeta:topicMeta)(row))).join('') || '<p class="wp-noresult">暂无匹配项</p>'
}
function directory(s,type,rows,id){
  const label=type==='entry'?'条目目录':'议题目录'
  return `<aside class="wp-directory"><div class="wp-dirhead"><h2>${label}</h2>${action('new-'+type,'新增','','plain small')}</div><label class="wp-search"><span class="sr-only">搜索${label}</span><input type="search" data-wp-search placeholder="搜索${label}" value="${esc(s.query)}"></label><div data-wp-rows>${directoryRows(s,type,rows,id)}</div></aside>`
}
const articleHead = (item,sub='',controls='')=>`<div class="wp-article-head">${sub?`<div class="wp-meta">${sub}</div>`:''}<h2>${esc(item.title)}</h2>${controls?`<div class="wp-actions">${controls}</div>`:''}</div>`
const facts = rows=>`<dl class="wp-facts">${rows.map(([k,v])=>`<div><dt>${esc(k)}</dt><dd>${v}</dd></div>`).join('')}</dl>`
const recordButton=(key,type,id,label)=>`<button class="btn plain small" type="button" data-wp="${key}" data-type="${esc(type)}" data-id="${esc(id)}">${esc(label)}</button>`
function locationsPanel(s,p,type,id){
  const links=worldLocations(s.canvasDraft?{...p,canvas:s.canvasDraft.value}:p,type,id)
  const linked=links.cards.length+links.edges.length+links.relations.length
  const button=(kind,row,label)=>recordButton('jump-result',kind,row.id,label)
  const spans=row=>!row.spans?.length?'':'<details><summary>生成时采用的片段 · '+row.spans.length+'</summary>'+row.spans.map(s=>'<p>生成稿第 '+(s.start+1)+'–'+s.end+' 字符</p><blockquote>'+esc(s.sample)+(s.end-s.start>s.sample.length?'…':'')+'</blockquote>').join('')+'</details>'
  return '<details class="wp-more" data-world-positions '+(s.showPositions===type+':'+id?'open':'')+'><summary>画布位置与关联 · '+linked+'</summary>'+
    links.cards.map(c=>'<p>'+button('node',c,(c.isOrigin?'来源卡片 · ':'卡片 · ')+c.path)+'</p>'+spans(c)).join('')+
    links.edges.map(e=>'<p>'+button('edge',e,'连线 · '+e.title+' · '+e.from+' / '+e.to)+'</p>'+spans(e)).join('')+
    links.relations.map(r=>'<p>'+button('relation',r,'关系提案 · '+r.title+' · '+reviewNames[r.status])+'</p>').join('')+
    links.missing.map(c=>'<p>原画布记录已移除 · '+esc(c.title)+'</p>'+spans(c)).join('')+
    (!links.cards.some(c=>!c.isOrigin)?recordButton('source-canvas',type,id,'将这份资料放入画布'):'')+'</details>'
}
function searchResults(s,p){
  if(!s.navQuery?.trim())return ''
  const list=searchWorldProject(s.canvasDraft?{...p,canvas:s.canvasDraft.value}:p,s.data.versions,s.navQuery,{offset:s.navOffset||0})
  return '<p role="status">'+list.total+' 项匹配</p>'+list.items.map(r=>'<p>'+recordButton('jump-result',r.type,r.id,r.kind+' · '+r.title)+'</p>').join('')+
    ((s.navOffset||0)>0?action('search-prev','上一页','','plain small'):'')+(list.nextOffset!=null?action('search-next','下一页','','plain small'):'')
}
function worldSearch(s,p){
  return '<details class="wp-more" data-world-search '+(s.searchOpen?'open':'')+'><summary>检索项目与画布</summary><label class="wp-search"><input type="search" aria-label="检索世界项目" maxlength="240" name="worldQuery" placeholder="条目、议题、卡片、连线或原文" value="'+esc(s.navQuery)+'"></label><div data-world-results>'+searchResults(s,p)+'</div></details>'
}
function readEntry(s,p,entry){
  if(!entry)return empty('写下第一条世界设定','可以先记录一个地点、一条力量规则，或一则尚待证实的传说。')+action('new-entry','新增条目','','primary')
  const linked=(s.canvasDraft?.value||p.canvas).nodes.some(r=>r.source?.type==='world' && r.source.id===entry.id)
  const meta=['scope','time','knowledge','source'].filter(k=>entry[k]).map(k=>[entryFields[k],esc(entry[k])])
  if(entry.aliases)meta.push(['别名',esc(entry.aliases)])
  const evidence=s.worldEvidence?.id===entry.id&&s.worldEvidence?.body===entry.body?s.worldEvidence:null
  const body=evidence?.start>=0?esc(entry.body.slice(0,evidence.start))+'<mark data-world-evidence-hit tabindex="-1">'+esc(evidence.quote)+'</mark>'+esc(entry.body.slice(evidence.start+evidence.quote.length)):esc(entry.body||'暂无正文')
  if(evidence)meta.unshift(['关系原句',esc(evidence.message)+'<blockquote data-world-evidence-note tabindex="-1">'+esc(evidence.quote)+'</blockquote>'])
  if(entry.citation)meta.push(['章节原句',esc(entry.citation.quote)+citationLink(p.id,entry)])
  meta.push(['小说引用',action('book-uses','查看采用此条目的小说',entry.id,'plain small')])
  if(p.entries.length>1)meta.push(['画布关系',action('propose-relation','据这段原文提出关系',entry.id,'plain small')])
  return `${articleHead(entry,badge(entry.category||'未分类')+badge(statusNames[entry.status]||'暂定')+badge(natureNames[entry.nature]||'客观事实'),action('edit-entry','编辑条目',entry.id)+action('entry-canvas',linked?'定位画布卡片':'放入画布',entry.id,'plain')+action('new-proposal','提出修订',entry.id,'plain'))}<div class="wp-body">${body}</div>${meta.length?facts(meta):''}${locationsPanel(s,p,'world',entry.id)}`
}
function readTopic(s,p,t){
  if(!t)return empty('从一个具体的问题开始','记录已有约束和备选方向，下一次还能接着推演。')+action('new-topic','新建议题','','primary')
  const linked=t.entryIds.map(id=>find(p.entries,id)).filter(Boolean)
  const proposals=p.proposals.filter(q=>q.topicId===t.id)
  const meta=['constraints','options','decisions','rejected','openQuestions'].filter(k=>t[k]).map(k=>[topicFields[k],esc(t[k])])
  meta.push(['世界画布',locationsPanel(s,p,'world_topic',t.id)])
  if(linked.length)meta.push(['相关条目',linked.map(e=>action('open-entry',e.title,e.id,'plain small')).join('')])
  if(proposals.length)meta.push(['相关提案',proposals.map(q=>action('open-proposal',q.entry.title+' · '+reviewNames[q.status],q.id,'plain small')).join('')])
  return `${articleHead(t,badge('构思议题'),action('edit-topic','编辑议题',t.id)+action('topic-proposal','整理为提案',t.id,'plain'))}<div class="wp-body">${esc(t.question||'尚未填写问题')}</div>${facts(meta)}<details class="wp-more"><summary>交给 AI 继续构思</summary><p>在已接入书屋的 AI 对话中指定本世界观和议题。AI 可读取约束、已否决方向和相关条目，并把新设定送到「提案审核」。</p>${facts([['世界观 ID',esc(p.id)],['议题 ID',esc(t.id)]])}</details>`
}
function entryForm(v){
  return `${textField('title',entryFields.title,v.title,{required:true,max:200})}${textField('body',entryFields.body,v.body,{required:true,rows:12})}<div class="wp-form-grid">${textField('category','分类',v.category,{hint:'如地理、历史、力量体系'})}${textField('status','设定状态',v.status,{options:statusNames})}${textField('nature','信息性质',v.nature,{options:natureNames})}</div><details class="wp-more" ${['scope','time','knowledge','source'].some(k=>v[k])?'open':''}><summary>范围、时期和资料依据</summary><div class="wp-form-grid">${['scope','time','knowledge','source'].map(k=>textField(k,entryFields[k],v[k])).join('')}</div></details>`
}
function topicForm(p,v){
  return textField('title',topicFields.title,v.title,{required:true,max:200})+['question','constraints','options','decisions','rejected','openQuestions'].map(k=>textField(k,topicFields[k],v[k],{rows:k==='question'?3:2,required:k==='question'})).join('')+
    (p.entries.length?`<details class="wp-more" ${v.entryIds.length?'open':''}><summary>相关条目（${v.entryIds.length}）</summary><div class="wp-checks">${p.entries.map(e=>`<label><input type="checkbox" name="entryIds" value="${esc(e.id)}" ${v.entryIds.includes(e.id)?'checked':''}>${esc(e.title)}</label>`).join('')}</div></details>`:'')
}
function editor(p,s,d){
  const v=d.value
  const kind=d.kind==='entry'?'世界书条目':d.kind==='topic'?'构思议题':'待审提案'
  let form=d.kind==='topic'?topicForm(p,v):entryForm(v)+textField('aliases','别名（可用顿号分隔）',v.aliases,{max:4000})+textField('loadRule','小说章前激活方式',v.loadRule||'auto',{options:{auto:'按范围与别名匹配，无范围时常驻',always:'常驻',keyword:'关键词或别名',location:'地点或别名'}})
  if(d.kind==='proposal'||d.kind==='amend'){
    const topicOptions={'':'无关联议题',...Object.fromEntries(p.topics.map(t=>[t.id,t.title]))}
    form=textField('topicId','关联议题',v.topicId,{options:topicOptions})+textField('reason','提出理由',v.reason,{rows:2,required:true})+form
    if(d.kind==='proposal'&&v.canvasOrigin&&s.canvasDraft)form+='<p>送审时会一并保存用于生成此提案的画布。</p>'
  }
  const base=currentDraftBase(s,d)
  const changed=stamp(base)!==stamp(d.original)
  return `<div class="wp-editor">${heading((d.kind==='proposal'?'提交':d.original?'编辑':'新增')+kind)}${changed?`<details class="wp-more" open><summary>原记录已有变动，请比较后保存</summary>${diffFields(base,d.value,d.kind==='topic'?topicFields:entryFields,p)}</details>`:''}<form data-wp-form="editor">${form}<div class="wp-actions">${primarySubmit(d.kind==='amend'?'保存待审修改':d.kind==='proposal'?'送入待审':changed?'确认并保存我的修改':'保存'+kind)}${action('cancel-editor','取消','','plain')}</div></form></div>`
}
function entryOrTopic(s,p,type){
  const isEntry=type==='entry',rows=isEntry?p.entries:p.topics
  const id=s[type]||rows[0]?.id
  const d=s.draft?.kind===type?s.draft:null
  return `<div class="wp-split">${directory(s,type,rows,id)}<article class="wp-page">${d?editor(p,s,d):isEntry?readEntry(s,p,find(rows,id)):readTopic(s,p,find(rows,id))}</article></div>`
}
function review(s,p){
  if(['proposal','amend'].includes(s.draft?.kind))return `<article class="wp-page wp-wide">${editor(p,s,s.draft)}</article>`
  const rows=[...p.proposals].reverse().sort((a,b)=>Number(b.status==='pending')-Number(a.status==='pending'))
  const current=find(rows,s.proposal)||rows[0]
  const list=rows.map(q=>selectRow('open-proposal',{...q,title:q.entry.title},q.id===current?.id,reviewNames[q.status])).join('')
  let detail=empty('没有需要审阅的提案','手动整理或 AI 提交的设定会先出现在这里。')
  if(current){
    const base=find(p.entries,current.targetId)
    const topic=find(p.topics,current.topicId)
    detail=articleHead(current.entry,badge(reviewNames[current.status])+badge(current.targetId?'修订条目':'新增条目'))+`<p class="wp-body">${esc(current.reason||'未填写理由')}</p>${topic?action('open-topic','关联议题 · '+topic.title,topic.id,'plain'):''}${diffFields(current.status==='pending'?base:current.before,current.entry,entryFields,p)}`
    detail+=locationsPanel(s,p,'world_proposal',current.id)+'<span data-world-design-origin="'+esc(current.id)+'"></span>'
    const accepted=p.entries.find(e=>e.id===(current.targetId||current.entry.id))
    if(accepted)detail+=action('open-entry','查看对应世界条目 · '+accepted.title,accepted.id,'plain small')
    if(current.original)detail+='<details class="wp-more"><summary>作者修改前的原提案</summary><p>'+esc(current.original.reason)+'</p>'+diffFields(current.original.entry,current.entry,entryFields,p)+'</details>'
    if(current.status==='pending'){
      const stale=Boolean(current.targetId)&&stamp(base??null)!==stamp(current.before??null)
      detail+=stale?`<p class="wp-error">原条目已更新。可依据最新版本重新提出修订，并搁置旧提案。</p><div class="wp-actions">${action('revise-proposal','按最新条目重提',current.id)}${action('reject','搁置旧提案',current.id,'plain')}</div>`:`<div class="wp-actions">${action('approve','采纳此提案',current.id,'primary')}${action('edit-pending','编辑待审内容',current.id)}${action('reject','搁置此提案',current.id,'outline')}</div>`
    }
  }
  return `<div class="wp-split"><aside class="wp-directory"><div class="wp-dirhead"><h2>提案目录</h2>${action('new-proposal','新增','','plain small')}</div>${list||'<p class="wp-noresult">暂无提案</p>'}</aside><article class="wp-page">${detail}</article></div>`
}

function versionDiff(p,v){
  const groups=worldVersionChanges(p,v.project)
  return groups.map(g=>`<details class="wp-more" ${g.changes.length?'open':''}><summary>${g.label} · ${g.changes.length} 项差异</summary>${g.changes.map(r=>{
    const fields=g.key==='entries'?entryFields:g.key==='topics'?topicFields:g.key==='designSkills'?{title:'名称',instructions:'有效指引',enabled:'允许委托选用',version:'版本',license:'许可证',source:'来源',installNotes:'安装说明',versionNotes:'版本说明'}:null
    if(fields)return `<details class="wp-change"><summary>${esc(r.kind+' · '+r.title)}</summary>${diffFields(r.now,r.old,fields,p)}</details>`
    const format=(row,world)=>{
      if(!row)return '（空）'
      if(g.key==='proposals')return [reviewNames[row.status],row.reason,row.entry?.body].filter(Boolean).join('\n')
      if(g.key==='relationProposals')return [reviewNames[row.status],row.relation.label,...['from','to'].map(k=>find(world.entries,row.relation[k])?.title||row.relation[k]),row.relation.quote].join('\n')
      const card=id=>find(world.canvas.nodes,id)?.title||id
      if(g.key==='nodes')return [row.title,row.kind,row.body,`位置 ${row.x}, ${row.y}`,row.parentId&&`上级卡片 ${card(row.parentId)}`,row.source?.id&&`来源 ${find(world.entries,row.source.id)?.title||row.source.id}`].filter(Boolean).join('\n')
      if(g.key==='edges')return [row.label,`${card(row.from)} ${({forward:'→',reverse:'←',both:'↔',none:'—'})[row.direction]||'—'} ${card(row.to)}`,row.body,row.notes?.from,row.notes?.to].filter(Boolean).join('\n')
    }
    const record=r.now && r.old && Object.keys({...r.now,...r.old}).filter(k=>stamp(r.now[k])!==stamp(r.old[k]))
    const raw=record?Object.fromEntries(record.map(k=>[k,{当前:r.now[k]??null,快照:r.old[k]??null}])):null
    return `<details class="wp-change"><summary>${esc(r.kind+' · '+r.title)}</summary>${facts([['当前',esc(format(r.now,p))],['快照',esc(format(r.old,v.project))]])}${raw?`<details><summary>完整字段差异</summary><pre class="wp-raw">${esc(JSON.stringify(raw,null,2))}</pre></details>`:''}</details>`
  }).join('')}</details>`).join('')
}
function versionExtras(p){
  const original=p.sourceArchive
  const files=original?Object.entries(original.files||{}).filter(([,f])=>f.provided!==false).map(([kind,f])=>'<a class="btn plain small" href="/api/world-references?'+new URLSearchParams({projectId:p.id,original:kind}).toString()+'">'+esc(f.name)+'</a>').join(''):''
  return '<section class="wp-page"><h2>版本共享与原件</h2><div class="wp-actions">'+action('share','管理快照引用权')+files+(p.derivedFrom?'<small>分支基线：'+esc(p.derivedFrom.title)+'</small>':'')+'</div></section>'
}
function versions(s,p){
  const list=s.data.versions
  const full=list.length>=128?'<p class="wp-description">命名快照已满。选择并清理一份已不用的快照，可继续留档。已固定在书中或共享中的版本会受到保护。'+(list.some(v=>v.recovery)?'恢复前的现况已存在预留位，清理普通快照后可供引用。':'恢复时如有尚未留档的改动，会另存一份供返回。')+'</p>':''
  return `<div class="wp-split"><aside class="wp-directory"><div class="wp-dirhead"><h2>已存快照 · ${list.length}</h2></div>${list.map(v=>selectRow('version',v,v.id===s.version?.id,date(v.createdAt))).join('')||'<p class="wp-noresult">尚无快照</p>'}</aside><article class="wp-page">${full}${s.version?`${articleHead({title:s.version.title},badge('恢复预览'))}<p class="wp-description">以下变化以当前世界观为起点，恢复后将采用快照内容，恢复前的内容会留档。</p>${versionDiff(p,s.version)}<div class="wp-actions">${action('read-snapshot','检索这份留档','')}${action('restore','恢复为此版本',s.version.id)}${action('branch','派生独立世界',s.version.id)}${action('export','导出备份','','plain')}${action('delete-version','删除这份快照',s.version.id,'plain')+action('close-version','返回版本管理','','plain')}</div>`:`${heading('版本管理')}<p class="wp-description">命名快照会保存当前条目、议题、提案和画布。可以先查看差异，再决定是否恢复。</p><form data-wp-form="snapshot">${textField('title','快照名称',s.snapshotTitle,{required:true,max:160,hint:'如：世界设定第一版'})}${primarySubmit('保存快照')}</form><div class="wp-rule">${action('export','导出当前项目')}</div>`}</article></div>`
}
function adapterFor(s){
  const p=s.data.project
  return {id:'world:'+p.id,project:{title:p.title},chapters:[],records:{world:p.entries},worldStudioSources:worldStudioSources(p),canvas:s.canvasDraft?.value||p.canvas}
}
const graphDirty=s=>Boolean(s.canvasDraft)
function canvasTools(s){
  if(s.busy)return '<span class="wp-caption" role="status">正在保存…</span>'
  if(!s.canvasDraft)return '<span class="wp-caption">画布已保存</span>'
  const diverged=stamp(s.canvasDraft.base)!==stamp(s.data.project.canvas)
  const diff=diverged?`<details class="wp-more"><summary>比较当前画布和本地修改</summary>${versionDiff(s.data.project,{project:{...s.data.project,canvas:s.canvasDraft.value}})}</details>`:''
  return `<span class="wp-caption">${diverged?'画布已有其他改动':'画布修改尚未保存'}</span>${diff}${action('save-canvas',diverged?'确认采用本地画布':'保存画布','','primary')}${action('discard-canvas','撤销未保存修改','','plain')}`
}
export async function worldProposalFromCanvas(adapter,nodeIds){
  const preview=await previewCanvasToText(adapter,{type:'world',nodeIds,trackOrigins:true})
  const item=preview.items[0]
  return {
    title:item.title,body:item.after,category:'设定',status:'candidate',targetId:'',topicId:'',
    source:`世界画布选区：${nodeIds.join('、')}`,
    canvasOrigin:preview.origins,
    reason:preview.needsFactConfirmation?'整理画布选区及子卡片。选区含尚待确认的信息，请核定其性质与适用范围。':'整理世界画布中的设定及关联。'
  }
}
async function openRelationSource(view,source){
  const s=view.state,p=s.data.project,entry=find(p.entries,source.id)
  if(!entry||!live(view))return
  openRecord(view,'entry',entry.id)
  if(s.tab!=='entries'||s.entry!==entry.id)return
  const evidence=await locateWorldEvidence(entry,source)
  if(!live(view)||s.data.project.revision!==p.revision||s.tab!=='entries'||s.entry!==entry.id)return
  s.worldEvidence=evidence
  paint(view)
  const hit=view.host.querySelector('[data-world-evidence-hit]')||view.host.querySelector('[data-world-evidence-note]')
  hit?.focus({preventScroll:true});hit?.scrollIntoView({block:'center'})
}
function mountGraph(view){
  const s=view.state, adapter=adapterFor(s)
  const project={...s.data.project,canvas:adapter.canvas}
  const recordsFor=id=>worldDerivedRecords(project,id)
  mountCanvas(view.host.querySelector('[data-narrative-canvas]'),adapter,{
    title:'世界画布',sourceCardTitles:true,
    relatedSources:id=>recordsFor(id).length>0,
    openRelatedSources(id){
      const records=recordsFor(id)
      const dialog=document.createElement('dialog');dialog.className='wr-dialog';dialog.setAttribute('aria-label','此卡片的关联原件')
      dialog.innerHTML='<header><h2>此卡片的关联原件</h2><button class="btn plain small" type="button" data-close>关闭</button></header><div class="wr-main">'+records.map(r=>recordButton('jump-result',r.type,r.id,(r.type==='world'?'世界条目 · ':'条目提案 · ')+r.title)).join('')+'</div>'
      document.body.append(dialog);dialog.addEventListener('close',()=>dialog.remove(),{once:true});dialog.showModal()
      dialog.onclick=e=>{const b=e.target.closest('button');if(!b)return;dialog.close();if(b.dataset.type)jumpResult(view,b.dataset.type,b.dataset.id)}
    },
    exportLabel:'整理为世界书提案',
    async exportSelection(nodeIds){
      try{
        const draft=await worldProposalFromCanvas(adapter,nodeIds)
        if(!live(view)||s.tab!=='canvas')return
        beginEditor(view,'proposal',null,draft)
      }catch(error){if(live(view)&&s.tab==='canvas'){markError(s,error);paint(view)}}
    },
    persist(){
      if(!live(view) || s.tab!=='canvas')return
      const base=s.canvasDraft?.base||s.data.project.canvas
      s.canvasDraft=stamp(base)===stamp(adapter.canvas)?null:{base,value:adapter.canvas}
      view.host.querySelector('[data-wp-canvas-tools]').innerHTML=canvasTools(s)
      const tab=view.host.querySelector('[data-wp="tab"][data-id="canvas"]')
      if(tab)tab.textContent='世界画布'+(s.canvasDraft?' ·':'')
    },
    relationEvidence(edgeId){
      const p={...s.data.project,canvas:adapter.canvas}
      return (p.relationProposals||[]).filter(row=>relationEdgeId(p,row)===edgeId).map(row=>{
        const r=row.relation
        const state=worldRelationEdge(p,row).state
        return {source:{type:'world',id:r.source,digest:r.digest},title:r.sourceTitle||find(p.entries,r.source)?.title||r.source,start:r.start,end:r.start==null?null:r.start+r.quote.length,quote:r.quote,changed:state==='changed',unverified:state==='unverified'}
      })
    },
    openSource(ref){
      if(!live(view))return
      if(ref.type==='world'&&ref.quote){void openRelationSource(view,ref);return}
      jumpResult(view,ref.type,ref.id)
    }
  })
  if(s.focus){focusCanvasItem(adapter.id,s.focus);s.focus=''}
}
function paint(view){
  if(!live(view))return
  const {host,state:s,id}=view
  const previous=typeof document==='undefined'?null:document.activeElement
  const ref=previous && host.contains(previous) && previous.dataset.wp ? {action:previous.dataset.wp,id:previous.dataset.id} : null
  if(!id)host.innerHTML=renderShelf(s)
  else if(!s.data || s.loading)host.innerHTML=`${action('shelf','所有世界观','','plain')}${messages(s)}${s.loading?empty('正在打开世界观…'):action('reload','重新读取')}`
  else{
    const p=s.data.project
    const pending=[...p.proposals,...(p.relationProposals||[])].filter(q=>q.status==='pending').length
    const nav=Object.entries(tabs).map(([key,label])=>`<button type="button" data-wp="tab" data-id="${key}" ${s.tab===key?'aria-current="page"':''}>${label}${key==='proposals'&&pending?` <span>${pending}</span>`:''}${key==='canvas'&&s.canvasDraft?' ·':''}</button>`).join('')
    const body=s.tab==='entries'?entryOrTopic(s,p,'entry'):s.tab==='topics'?entryOrTopic(s,p,'topic'):s.tab==='proposals'?review(s,p)+worldRelationQueue(p):s.tab==='versions'?versions(s,p)+versionExtras(p):s.tab==='design'?'<div data-world-design></div>':`<div class="wp-actions wp-canvas-tools" data-wp-canvas-tools>${canvasTools(s)}</div>${canvasPanel()}`
    host.innerHTML=`<header class="wp-project-head"><div>${action('shelf','‹ 所有世界观','','plain small')}<h1>${esc(p.title)}</h1></div><div class="wp-actions">${action('reload','刷新资料','','plain small')}</div></header><nav class="wp-tabs" aria-label="世界观工作区">${nav}</nav>${worldSearch(s,p)}${messages(s)}${body}`
    const searchBox=host.querySelector('[data-world-search]')
    if(searchBox)searchBox.ontoggle=e=>{if(e.currentTarget.isConnected)s.searchOpen=e.currentTarget.open}
    const origin=host.querySelector('[data-world-design-origin]')
    if(origin){
      const params=new URLSearchParams({projectId:p.id,proposalJob:origin.dataset.worldDesignOrigin})
      void api('/api/world-design?'+params).then(({jobId})=>{
        if(jobId&&origin.isConnected)origin.innerHTML=action('design-evidence','查看专精委托的冻结取材',jobId,'plain small')
      }).catch(()=>{if(origin.isConnected)origin.textContent='委托来源暂时无法查询。'})
    }
    if(s.tab==='canvas'){
      mountGraph(view)
      // The card surface also accepts gestures outside its buttons. Keep the
      // submitted layout stable until we know whether that save succeeded.
      if(s.busy)host.querySelector('[data-narrative-canvas]').inert=true
    }
    if(s.tab==='design')mountWorldDesign(host.querySelector('[data-world-design]'),p,(skill,revision,saved)=>write(view,{action:'saveDesignSkill',skill},saved,revision),id=>locationsPanel(s,p,'world_skill',id),s.focusSkill)
  }
  if(s.busy)for(const el of host.querySelectorAll('button,input,textarea,select'))el.disabled=true
  else if(ref)[...host.querySelectorAll('[data-wp]')].find(el=>el.dataset.wp===ref.action && el.dataset.id===ref.id)?.focus({preventScroll:true})
}
function beginEditor(view,kind,original=null,values={}){
  const s=view.state
  if(!discardEditor(s))return
  const defaults=kind==='topic'?{title:'',question:'',entryIds:[]}:{title:'',body:'',category:'',nature:'fact',status:'tentative'}
  s.draft={kind,original,proposalId:kind==='proposal'?crypto.randomUUID():'',dirty:Boolean(values.body),value:{...defaults,...structuredClone(original),id:original?.id||crypto.randomUUID(),...values}}
  s.tab=kind==='entry'?'entries':kind==='topic'?'topics':'proposals'
  s.message='';s.error=''
  paint(view)
  view.host.querySelector('[data-wp-form="editor"] [name="title"]')?.focus()
}
function discardEditor(s){
  if(s.draft?.dirty&&!window.confirm('放弃当前编辑中的修改？'))return false
  s.draft=null
  return true
}
function openRecord(view,kind,id){
  const s=view.state
  if(s.draft?.kind===kind&&!discardEditor(s))return
  s.worldEvidence=null
  s[kind]=id;s.tab=kind==='entry'?'entries':kind==='topic'?'topics':'proposals';s.message='';s.error=''
  s.query='';paint(view)
}
function jumpResult(view,type,id){
  const s=view.state,p=s.data.project
  if(type==='world_skill'&&!focusWorldDesignSkill(p.id,id))return
  if(s.draft&&!discardEditor(s))return
  s.showPositions='';s.searchOpen=false;s.focusSkill=''
  if(type==='world'||type==='world_topic'||type==='world_proposal'){openRecord(view,{world:'entry',world_topic:'topic',world_proposal:'proposal'}[type],id);return}
  if(type==='node'||type==='edge'){s.tab='canvas';s.focus=id;paint(view);return}
  if(type==='version'){s.tab='versions';void previewVersion(view,id);return}
  if(type==='relation'||type==='world_skill'){
    s.tab=type==='relation'?'proposals':'design'
    if(type==='world_skill')s.focusSkill=id
    paint(view)
    const sel=type==='relation'?'[data-world-relation]':'[data-skill-row]'
    const row=[...view.host.querySelectorAll(sel)].find(el=>(el.dataset.worldRelation||el.dataset.skillRow)===id)
    if(row){if(type==='relation')row.open=true;row.scrollIntoView({block:'center'});row.querySelector('summary,button')?.focus({preventScroll:true})}
  }
}
async function previewVersion(view,id){
  const s=view.state,token=Symbol('preview')
  s.previewRequest=token
  s.error='';s.message='正在读取快照…';paint(view)
  try{
    const data=await api(projectURL(view.id,{versionId:id}))
    if(!live(view)||s.previewRequest!==token||s.tab!=='versions')return
    s.version={...find(s.data.versions,id),id,project:data.project};s.message=''
  }catch(error){if(!live(view)||s.previewRequest!==token)return;markError(s,error)}
  paint(view)
}
async function exportProject(view){
  try{
    const data=await api(projectURL(view.id,{export:1}))
    if(!live(view))return
    const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'})
    const url=URL.createObjectURL(blob),a=document.createElement('a')
    a.href=url;a.download=`${view.state.data.project.title}·世界观备份.json`;a.click()
    setTimeout(()=>URL.revokeObjectURL(url),30000)
  }catch(error){markError(view.state,error);drawIfCurrent(view.state)}
}
function onClick(view,event){
  const b=event.target.closest('[data-wp]')
  if(!b||!view.host.contains(b))return
  const s=view.state, id=b.dataset.id, key=b.dataset.wp
  if(s.busy)return
  const p=s.data?.project
  if(key==='reload'){reload(view);return}
  if(key==='shelf'||key==='project'){view.navigate?.(key==='shelf'?'':id);return}
  if(key==='import'){view.host.querySelector('[data-wp-file]').click();return}
  if(key==='new-project'){s.creating=true;s.error='';paint(view);view.host.querySelector('[name="title"]')?.focus();return}
  if(key==='cancel-create'){if(s.title.trim()&&!window.confirm('放弃这个未创建的世界观名称？'))return;s.creating=false;s.title='';paint(view);return}
  if(!p||s.loading)return
  if(key==='design-evidence'){openDesignEvidence(p,id,(type,target)=>jumpResult(view,type,target));return}
  if(key==='jump-result'){jumpResult(view,b.dataset.type,id);return}
  if(key==='search-prev'||key==='search-next'){
    s.navOffset=Math.max(0,(s.navOffset||0)+(key==='search-next'?40:-40))
    view.host.querySelector('[data-world-results]').innerHTML=searchResults(s,p);return
  }
  if(key==='tab'){
    const refreshProposals=id==='proposals' && s.tab!=='proposals'
    s.tab=id;s.query='';s.error='';s.message='';s.previewRequest=null
    if(refreshProposals)reload(view);else paint(view)
    return
  }
  if(key.startsWith('open-')){openRecord(view,key.slice(5),id);return}
  if(key==='cancel-editor'){if(discardEditor(s))paint(view);return}
  if(key==='new-entry'||key==='edit-entry'){beginEditor(view,'entry',find(p.entries,id));return}
  if(key==='new-topic'||key==='edit-topic'){beginEditor(view,'topic',find(p.topics,id));return}
  if(key==='edit-pending'){
    const row=find(p.proposals,id)
    if(row?.status==='pending')beginEditor(view,'amend',row.entry,{amendId:id,topicId:row.topicId,reason:row.reason})
    return
  }
  if(['topic-proposal','new-proposal','revise-proposal'].includes(key)){
    const prev=key==='revise-proposal'?find(p.proposals,id):null
    const target=key==='topic-proposal'?'':prev?prev.targetId:id
    beginEditor(view,'proposal',find(p.entries,target),{...prev?.entry,targetId:target,topicId:prev?.topicId||(key==='topic-proposal'?id:''),reason:prev?.reason||''});return
  }
  if(key==='entry-canvas'||key==='source-canvas'){
    const type=b.dataset.type||'world'
    const a=adapterFor(s)
    const nodes=a.canvas.nodes.filter(n=>n.source?.type===type&&n.source.id===id)
    if(nodes.length>1){s.showPositions=type+':'+id;paint(view);view.host.querySelector('[data-world-positions][open]')?.scrollIntoView({block:'center'});return}
    if(nodes.length)s.focus=nodes[0].id
    else{
      const count=a.canvas.nodes.filter(n=>!n.parentId&&!n.spaceId).length
      try{
        const result=applyCanvas(a,[{op:'upsert_node',source:{type,id},x:48+(count%4)*245,y:56+Math.floor(count/4)*153}])
        s.focus=result.ids[0];s.canvasDraft={base:s.canvasDraft?.base||p.canvas,value:a.canvas}
      }catch(error){markError(s,error);paint(view);return}
    }
    s.tab='canvas';paint(view);return
  }
  if(key==='save-canvas' && graphDirty(s)){
    if(stamp(s.canvasDraft.base)!==stamp(p.canvas)&&!window.confirm('采用本地画布并替换服务器上的当前画布？'))return
    write(view,{action:'saveCanvas',canvas:s.canvasDraft.value},()=>{s.canvasDraft=null;s.message='画布已保存。'});return
  }
  if(key==='discard-canvas'){if(window.confirm('撤销这次尚未保存的画布修改？')){s.canvasDraft=null;paint(view)}return}
  if(key==='branch'){openWorldBranch(p,s.version,view.navigate);return}
  if(key==='share'){openWorldSharing(p,s.data.versions.filter(v=>!v.recovery));return}
  if(key==='propose-relation'){openWorldRelation(p,id,()=>reload(view));return}
  if(key==='relation-original'||key==='relation-edge'){
    const row=find(p.relationProposals||[],id)
    if(!row)return
    if(key==='relation-original'){void openRelationSource(view,{...row.relation,id:row.relation.source});return}
    const edge=relationEdgeId(p,row)
    if(edge){s.tab='canvas';s.focus=edge;paint(view)}
    return
  }
  if(key==='approve-relation'||key==='reject-relation'){
    const fields=[...b.closest('[data-world-relation]').querySelectorAll('select')]
    const missing=key==='approve-relation'&&fields.find(el=>!el.value)
    if(missing){missing.setCustomValidity('请选择要连接的画布分支。');missing.reportValidity();missing.setCustomValidity('');return}
    write(view,{action:'decideRelation',decision:key==='approve-relation'?'approve':'reject',proposalId:id,endpoints:Object.fromEntries(fields.map(el=>[el.name,el.value]))},()=>{s.message='关系审核已保存。'});return
  }
  if(key==='approve'||key==='reject'){
    write(view,{action:'decide',proposalId:id,decision:key},()=>{s.message=key==='approve'?'已采纳，世界书条目已更新。':'提案已搁置。'});return
  }
  if(key==='version'){previewVersion(view,id);return}
  if(key==='book-uses'){openBookUses(p.id,id);return}
  if(key==='read-snapshot'&&s.version){openWorldSnapshot(s.version.project,s.version.title);return}
  if(key==='close-version'){s.version=null;paint(view);return}
  if(key==='delete-version'&&s.version?.id===id){
    if(window.confirm('删除命名快照「'+s.version.title+'」？当前世界内容将保留。'))write(view,{action:'deleteVersion',versionId:id},()=>{s.message='所选快照已删除。'})
    return
  }
  if(key==='restore'){
    if((s.canvasDraft||s.draft?.dirty)&&!window.confirm('恢复后本地仍保留编辑草稿，保存草稿时请核对差异。继续恢复？'))return
    if(window.confirm('已核对差异，确认把本世界观恢复为所选快照？'))write(view,{action:'restore',versionId:id},()=>{s.message='已恢复所选版本。';s.entry='';s.topic='';s.proposal=''})
    return
  }
  if(key==='export')exportProject(view)
}

function trackForm(view,target) {
  const s=view.state,form=target.closest('[data-wp-form]')
  if(!form||!target.name)return
  switch(form.dataset.wpForm){
    case 'create':s.title=target.value;break
    case 'snapshot':s.snapshotTitle=target.value;break
    case 'editor':{
      const d=s.draft
      if(!d)return
      d.value[target.name]=target.name==='entryIds'?[...form.querySelectorAll('[name="entryIds"]:checked')].map(el=>el.value):target.value
      d.dirty=true
      break
    }
  }
}
function onInput(view,event){
  const target=event.target,s=view.state
  if(target.name==='worldQuery'){
    s.navQuery=target.value;s.navOffset=0;s.searchOpen=true
    view.host.querySelector('[data-world-results]').innerHTML=searchResults(s,s.data.project)
    return
  }
  if(target.matches('[data-wp-search]')){
    s.query=target.value
    const type=s.tab==='entries'?'entry':'topic',rows=s.data.project[s.tab]
    view.host.querySelector('[data-wp-rows]').innerHTML=directoryRows(s,type,rows,s[type]||rows[0]?.id)
    return
  }
  trackForm(view,target)
}
function created(view,result){
  const s=view.state
  s.creating=false;s.title='';s.list=null;s.busy=false
  if(live(view))view.navigate?.(result.project.id)
}
async function onChange(view,event){
  const target=event.target
  if(!target.matches('[data-wp-file]')){trackForm(view,target);return}
  const file=target.files?.[0]
  if(!file)return
  try{
    const backup=JSON.parse(await file.text())
    if(!live(view))return
    await write(view,{action:'import',backup},r=>created(view,r))
  }catch(error){markError(view.state,new Error('文件无法导入，请选择从世界观项目导出的 JSON 备份。'));drawIfCurrent(view.state)}
}
function onSubmit(view,event){
  const form=event.target
  if(!form.matches('[data-wp-form]'))return
  event.preventDefault()
  const s=view.state
  if(s.busy||s.loading)return
  const type=form.dataset.wpForm
  if(type==='create'){write(view,{action:'create',title:s.title},r=>created(view,r));return}
  if(type==='snapshot'){write(view,{action:'snapshot',title:s.snapshotTitle},()=>{s.snapshotTitle='';s.message='快照已保存。'});return}
  const d=s.draft
  if(type!=='editor'||!d)return
  const base=currentDraftBase(s,d)
  if(stamp(base)!==stamp(d.original)&&!window.confirm('已核对当前记录与草稿的差异，确认使用这份修改？'))return
  if(d.kind==='entry'){
    write(view,{action:'saveEntry',entry:d.value},()=>{s.draft=null;s.entry=d.value.id;s.message='条目已保存。'})
  }else if(d.kind==='topic'){
    write(view,{action:'saveTopic',topic:d.value},()=>{s.draft=null;s.topic=d.value.id;s.message='议题已保存。'})
  }else if(d.kind==='amend'){
    const {amendId,topicId,reason,...entry}=d.value
    write(view,{action:'editProposal',proposalId:amendId,topicId,reason,entry},()=>{s.draft=null;s.proposal=amendId;s.message='候选修改已保存，等待采纳。'})
  }else{
    const {targetId,topicId,reason,...entry}=d.value
    const canvas=entry.canvasOrigin&&s.canvasDraft
    if(canvas&&stamp(canvas.base)!==stamp(s.data.project.canvas)){s.error='画布在其他地方已改动。请先到世界画布比较并保存，再送审。';paint(view);return}
    write(view,{action:'propose',...(canvas?{canvas:canvas.value}:{}),proposal:{proposalId:d.proposalId,targetId,topicId,reason,entry}},()=>{
      if(canvas)s.canvasDraft=null
      s.draft=null;s.proposal=d.proposalId;s.message='提案已送入待审。'
    })
  }
}
