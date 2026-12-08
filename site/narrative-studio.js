import {capturePassage,eventAxis,hookStages,knowledgeStates,locatePassage,narrativeTypes,related,reorderChapter,reviewStorySpeech,saveStoryNode,sourceJudgments,speechActs,storyNodes} from './narrative-model.js'
import {chapterStoryLinks,localReference,locateReference,sameStoryReference,searchLocalSources,searchStoryRecords,sourceSpans,storyBacklinks,storyEvidence} from './narrative-sources.js'
import {textDigest} from './manuscript.js'

const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c])
const views=new Map(),sessions=new WeakMap()
const choices=o=>Object.entries(o).map(([id,title])=>({id,title}))
const button=(task,label,id='')=>`<button type="button" class="btn outline small" data-story-action="${task}" data-id="${escape(id)}">${escape(label)}</button>`
const options=(rows,value)=>rows.map(r=>`<option value="${escape(r.id)}" ${(Array.isArray(value)?value.includes(r.id):r.id===String(value??''))?'selected':''}>${escape(r.title)}</option>`).join('')
const select=(name,label,rows,value,required=false,multiple=false)=>`<label>${escape(label)}<select name="${name}" ${required?'required':''} ${multiple?'multiple size="3"':''}>${options([...(multiple?[]:[{id:'',title:required?'请选择':'未指定'}]),...rows],value)}</select></label>`
const field=(name,label,value='',area=false,required=false)=>`<label>${escape(label)}${area?`<textarea name="${name}" rows="3" ${required?'required':''}>${escape(value)}</textarea>`:`<input name="${name}" value="${escape(value)}" ${required?'required':''}>`}</label>`
const guide={line:'将同一事件加入多条线，可在各条线上看到它。',event:'故事时点相同表示同时；日期未定时，使用先后关系。',object:'同一对象可按故事发生顺序或章节呈现顺序查看。',fact:'此处为作者设定，持有人的说法和信念请记在认知变化中。',knowledge:'只填写该人物此刻能说出的判断与他亲历的依据。',hook:'为一条明线或暗线选定被勾住的人、地点或物件。',mark:'把埋设、呼应或回收定位到具体事件和原句。',citation:'记录作者核对原文后的判断，可同时绑定章节选段。'}
export function narrativePanel(){return '<details class="story-studio" data-narrative-studio><summary>叙事线索</summary><div data-story-body></div></details>'}
function defaultState(){return {open:false,tab:'chapter',axis:'story',filterLine:'',compareLine:'',filterObject:'',focus:'',draft:null,error:'',results:null,term:'',registryTerm:'',registryType:'',receipts:[],busy:false}}
const byId=(book,id)=>storyNodes(book).find(n=>n.id===id)
const anchors=n=>n.story?.anchor
function controlLinks(n,book){
  const all=storyNodes(book),links=book.canvas.edges.filter(e=>e.storyRole&&(e.from===n.id||e.to===n.id))
  return links.map(e=>{const other=all.find(item=>item.id===(e.from===n.id?e.to:e.from));return other?button('record',e.label+' · '+other.title+(e.body?' · '+e.body:''),other.id):''}).join('')
}
function row(book,n){
  const chapter=book.chapters.find(c=>c.id===n.timing?.chapterId),details=[narrativeTypes[n.story.type],n.story.visibility==='hidden'?'暗线':'',n.story.category,n.timing?.storyOrder?'故事 '+n.timing.storyOrder:n.story.type==='event'?'故事时点未定':'',chapter?.title,n.timing?.narrativeOrder?'章内 '+n.timing.narrativeOrder:'',({planned:'计划待写',occurred:'已发生',idea:'构思中',discarded:'已放弃'})[n.timing?.occurrence],n.story.stage&&hookStages[n.story.stage]]
  if(n.story.dateLabel)details.push(n.story.dateLabel)
  for(const hit of n.matchedEvidence||[])details.push(hit.direct?'本记录依据':'关联依据 · '+hit.ownerTitle)
  if(n.story.type==='event'||n.story.type==='mark')details.push(n.story.anchor?'已绑定正文':'未绑定正文')
  return `<button class="story-row" data-story-action="record" data-id="${escape(n.id)}" type="button"><strong>${escape(n.title)}</strong><small>${escape(details.filter(Boolean).join(' · '))}</small></button>`
}
function orderControls(book,currentId){
  const volumes=new Map()
  for(const ch of book.chapters)volumes.set(ch.scene.volume,(volumes.get(ch.scene.volume)||0)+1)
  const movable=book.chapters.filter(ch=>volumes.get(ch.scene.volume)>1)
  if(!movable.length)return ''
  const current=movable.find(ch=>ch.id===currentId)||movable[0]
  return `<details class="story-order"><summary>调整同卷章节呈现顺序</summary>
    <form class="story-grid" data-story-reorder>
      ${select('chapter','移动章节',movable,current.id,true)}
      <label>读者接着读哪章<select name="before"></select></label>
      <p data-order-preview aria-live="polite"></p>
      <button class="btn outline small" type="submit">调整目录顺序</button>
    </form></details>`
}
function updateOrderPreview(form,book,reset){
  if(!form)return
  const chapter=book.chapters.find(ch=>ch.id===form.elements.chapter.value)
  if(!chapter)return
  const siblings=book.chapters.filter(ch=>ch.scene.volume===chapter.scene.volume)
  const before=form.elements.before
  const following=siblings[siblings.indexOf(chapter)+1]?.id||''
  if(reset){
    before.innerHTML=options([...siblings.filter(ch=>ch!==chapter),{id:'',title:'放到卷末'}],following)
  }
  const next=siblings.find(ch=>ch.id===before.value)
  const changed=before.value!==following
  const preview=form.querySelector('[data-order-preview]')
  preview.textContent=changed
    ?next?`换序后，先读「${chapter.title}」，接着读「${next.title}」。`:`换序后，「${chapter.title}」将放在本卷最后。`
    :'当前为原目录位置。选择新的位置可预览阅读顺序。'
  form.querySelector('[type=submit]').disabled=!changed
}
function tabRows(view){
  const {book,ctx,s}=view,chapter=ctx.chapter
  if(s.tab==='axes'){
    const events=eventAxis(book,{axis:s.axis,lineId:s.filterLine,objectId:s.filterObject})
    const lines=storyNodes(book,'line'),list=items=>items.map(n=>row(book,n)).join('')||'<p>还没有符合筛选的事件。</p>'
    const compare=s.filterLine&&s.compareLine&&s.compareLine!==s.filterLine,other=compare&&eventAxis(book,{axis:s.axis,lineId:s.compareLine,objectId:s.filterObject})
    return `<div class="story-grid">${select('axis','时间轴',choices({story:'故事发生顺序',chapter:'章节呈现顺序'}),s.axis,true)}${select('filterLine','剧情线',lines,s.filterLine)}${s.filterLine&&lines.length>1?select('compareLine','并排比较',lines.filter(n=>n.id!==s.filterLine),s.compareLine):''}${select('filterObject','对象',storyNodes(book,'object'),s.filterObject)}</div>
      ${s.axis==='chapter'?orderControls(book,chapter?.id):''}
      ${s.axis==='chapter'&&s.orderReceipt?`<p class="story-order-receipt" role="status">${escape(s.orderReceipt)}</p>`:''}
      ${compare?`<div class="story-compare">${[[s.filterLine,events],[s.compareLine,other]].map(([id,items])=>`<section><h3>${escape(byId(book,id)?.title)}</h3>${list(items)}</section>`).join('')}</div>`:list(events)}`
  }
  const all=storyNodes(book)
  const appearances=chapter?new Set(storyBacklinks(book,{type:'chapters',id:chapter.id}).map(n=>n.id)):new Set()
  const chapterEvents=new Set(all.filter(n=>n.story.type==='event'&&n.timing?.chapterId===chapter?.id).map(n=>n.id))
  for(const e of book.canvas?.edges||[])if(e.storyRole==='line'&&chapterEvents.has(e.from))appearances.add(e.to)
  for(const mark of all.filter(n=>n.story.type==='mark'))if(related(book,mark.id,'event').some(id=>chapterEvents.has(id)))for(const id of related(book,mark.id,'hook')){appearances.add(id);for(const line of related(book,id,'hookLine'))appearances.add(line)}
  const here=chapter?all.filter(n=>appearances.has(n.id)||[n.timing?.chapterId,n.story.chapterId,n.story.anchor?.chapterId].includes(chapter.id)||related(book,n.id,'event').some(id=>chapterEvents.has(id))):[]
  if(s.tab==='chapter')return here.length?here.map(n=>row(book,n)).join(''):'<p>当前章节尚未登记叙事记录。</p>'
  const matches=searchStoryRecords(book,s.registryTerm,s.registryType),count=s.registryLimit||40
  return `<form data-story-registry><div class="story-grid">${field('registryTerm','搜索本书叙事记录',s.registryTerm)}${select('registryType','记录类型',choices(narrativeTypes),s.registryType)}<button class="btn outline small" type="submit">检索记录</button></div></form><p>${matches.length} 条记录</p>${matches.slice(0,count).map(n=>row(book,n)).join('')}${matches.length>count?button('registry-more','显示更多'):''}`
}
function draftFrom(book,type,id='',origin=null){
  const node=byId(book,id),s=node?.story||{}
  return {...s,type,id,base:id?recordVersion(book,id):null,dirty:false,title:node?.title||origin?.title||'',body:node?.body||'',origin:origin||s.origin,references:s.references?.slice(),lineNotes:Object.fromEntries((book.canvas?.edges||[]).filter(e=>e.from===id&&e.storyRole==='line').map(e=>[e.to,e.body])),
    chapterId:node?.timing?.chapterId||s.chapterId,storyOrder:node?.timing?.storyOrder??'',presentationOrder:node?.timing?.narrativeOrder??'',occurrence:node?.timing?.occurrence||'planned',
    links:Object.fromEntries(['line','object','before','parent','actor','fact','event','hook','hookLine','target'].map(role=>[role,related(book,id,role)]))}
}
const recordVersion=(book,id)=>JSON.stringify([byId(book,id)||null,(book.canvas?.edges||[]).filter(e=>e.storyRole&&e.from===id).map(e=>[e.storyRole,e.to,e.body]).sort()])
const sourceNames={world:'世界书条目',plots:'大纲或情节',characters:'角色资料',skills:'写作 Skill',chapters:'章节正文',world_sources:'世界书原件',narrative:'叙事记录'}
function sourcePicker(d){
  const picked=(d.references||[]).map((r,i)=>`<li><strong>${escape(r.title||r.id)}</strong> · ${escape(sourceNames[r.type])}${r.quote?`<blockquote>${escape(r.quote)}</blockquote>`:''}${button('remove-evidence','移除此依据',i)}</li>`).join('')
  let content=picked?`<ul>${picked}</ul>`:''
  if(!d.picker)return content+button('start-evidence','添加原文依据')
  const p=d.picker
  content+=`<section data-story-picker><div class="story-actions">${field('evidenceQuery','搜书内资料、章节或叙事记录',p.query)}${button('find-evidence','查找资料')}${button('close-evidence','收起查找')}</div>`
  if(p.hits)content+=p.hits.length?p.hits.slice(0,p.count||30).map((r,i)=>button('select-evidence',r.title+' · '+(r.recordType?narrativeTypes[r.recordType]:sourceNames[r.type]),i)).join('')+(p.hits.length>(p.count||30)||p.next!=null?button('more-evidence','更多资料'):''):'<p>未找到匹配的资料。</p>'
  if(p.source){const src=p.source;content+=`<h4>${escape(src.title)}</h4><label>选中要引用的原句<textarea readonly rows="5" data-evidence-text>${escape(src.body)}</textarea></label><div class="story-actions">${src.page>0?button('previous-page','前一页'):''}${src.next!=null?button('next-page','后一页'):''}${button('add-evidence','采用所选原句')}${button('add-entry','引用整个条目')}</div>`}
  return content+'</section>'
}
function relationshipPicker(book,d,role,label,rows,multi,required){
  const chapterNames=new Map(book.chapters.map(c=>[c.id,c.title]))
  const titles=new Map((book.canvas?.nodes||[]).map(n=>[n.id,n.title]))
  for(const e of book.canvas?.edges||[])titles.set(e.id,e.label)
  const contexts=new Map(),counts=new Map()
  for(const n of rows){
    const chapter=n.timing?.chapterId||n.story?.chapterId||n.story?.anchor?.chapterId
    const context=[chapterNames.get(chapter),titles.get(n.parentId||n.spaceId),n.story.category,n.story.dateLabel].filter(Boolean).join(' · ')
    const name=[n.title,context].filter(Boolean).join(' · ')
    contexts.set(n.id,name);counts.set(name,(counts.get(name)||0)+1)
  }
  const items=rows.map(n=>{const title=contexts.get(n.id);return {id:n.id,title:counts.get(title)>1?title+' · '+n.id:title}})
  const ids=d.links[role]||[],term=d.linkQueries?.[role]||'',filter='<input type="search" data-link-search="'+role+'" aria-label="搜索'+escape(label)+'" placeholder="搜索名称、章节或分支" value="'+escape(term)+'">'
  const matches=r=>r.title.toLocaleLowerCase().includes(term.toLocaleLowerCase())
  if(!multi)return '<div class="story-link-pick">'+filter+select('link-'+role,label,items.filter(r=>matches(r)||ids.includes(r.id)),ids[0],required)+'</div>'
  const chosen=items.filter(r=>ids.includes(r.id)).map(r=>r.title)
  const checks=items.map(r=>'<label data-link-row '+(!matches(r)?'hidden':'')+'><input type="checkbox" name="link-'+role+'" value="'+escape(r.id)+'" '+(ids.includes(r.id)?'checked':'')+'>'+escape(r.title)+'</label>').join('')
  return '<fieldset class="story-link-pick"><legend>'+escape(label)+'</legend>'+filter+'<div class="story-link-options">'+checks+'</div><small>已选 · '+escape(chosen.join('、')||'无')+'</small></fieldset>'
}
function editor(view){
  const {book,s,ctx}=view,d=s.draft,type=d.type
  const help=guide[type]||(type==='note'?'先保存想法，之后可以据此建立事件或钩子。':'在具体事件或原句记录读者此时看见的内容。')
  function link(role,label,target,multi=false,required=false,rows=storyNodes(book,target)){return relationshipPicker(book,d,role,label,rows.filter(n=>n.id!==d.id),multi,required)}
  let special=''
  if(type==='line')special=select('visibility','明暗',choices({visible:'明线',hidden:'暗线'}),d.visibility||'visible',true)+link('parent','所属主线','line')
  if(type==='object')special=select('category','对象类型',choices({'人物':'人物','地区':'地区','组织':'组织','物件':'物件','其他':'其他'}),d.category||'人物',true)
  if(type==='event')special=select('chapterId','呈现章节',book.chapters,d.chapterId??ctx.chapter?.id)+field('storyOrder','故事时点（正整数，可留空）',d.storyOrder)+field('presentationOrder','章内呈现顺序',d.presentationOrder)+select('occurrence','发生状态',choices({planned:'计划待写',occurred:'已经发生',idea:'构思中',discarded:'已放弃'}),d.occurrence,true)+link('line','推进哪些线（可多选）','line',true)+link('object','涉及哪些对象（可多选）','object',true)+link('before','此后发生的事件（可多选）','event',true)
  if(type==='hook')special=link('hookLine','所属线','line',false,true)+link('target','挂到哪个对象','object',false,true)
  if(type==='mark')special=link('hook','哪个钩子','hook',false,true)+link('event','在哪个事件','event',false,true)+select('stage','钩子进展',choices(hookStages),d.stage||'plant',true)
  if(type==='knowledge')special=link('actor','持有人','object',false,true,storyNodes(book,'object').filter(n=>n.story.category==='人物'))+link('fact','讨论的是哪项事实','fact',false,true)+link('event','发生于哪个事件','event',false,true)+select('state','认知状态',choices(knowledgeStates),d.state||'unknown',true)+field('belief','此人此刻所信的内容',d.belief,true)+field('evidence','本人如何获知或形成判断',d.evidence,true)+field('publicStatement','此人对外的说法（可选）',d.publicStatement,true)
  if(type==='citation')special=select('judgment','来源判断',choices(sourceJudgments),d.judgment||'supports',true)
  if(type==='event'){
    special+=field('dateLabel','世界内日期或时刻',d.dateLabel||'')
    for(const id of d.links.line)special+=field('meaning-'+id,'对「'+(byId(book,id)?.title||'剧情线')+'」的意义',d.lineNotes[id]||'',true)
  }
  if(type==='knowledge')special+=field('credibility','作者对来源可信度的判断（可留空）',d.credibility||'')
  if(type==='reveal')special=link('fact','向读者揭示的事实','fact',false,true)+link('event','呈现这条线索的事件','event',false,true)
  const sources=['characters','world','plots'].flatMap(t=>book.records[t].map(r=>({id:t+'/'+r.id,title:r.title})))
  const current=d.origin?d.origin.type+'/'+d.origin.id:''
  if(current&&!sources.some(s=>s.id===current))sources.unshift({id:current,title:d.origin.title})
  return `<form data-story-form><h3>${d.id?'编辑':'新建'}${narrativeTypes[type]}</h3><p>${help}</p>${field('title','名称',d.title,false,true)}<div class="story-grid">${special}</div>${field('body',type==='fact'?'作者掌握的事实':'说明',d.body,true)}${select('origin','主要依据条目',sources,current)}${sourcePicker(d)}<p>${d.anchor?escape('已关联原句　'+d.anchor.quote.slice(0,80)):ctx.chapter?'可将本章选段关联到这条记录。':''}</p><div class="story-actions">${ctx.chapter?button('capture','绑定当前选段'):''}${d.anchor?button('clear-anchor','解除段落关联'):''}<button type="submit" class="btn primary small">保存记录</button>${button('cancel','取消')}</div></form>`
}
function detail(view,n){
  const {book,s}=view,story=n.story,anchor=story.anchor
  function passage(text,field){
    const r=s.evidenceText
    if(r?.id!==n.id||r.field!==field||r.start==null||text.slice(r.start,r.end)!==r.quote)return escape(text)
    return escape(text.slice(0,r.start))+'<mark>'+escape(text.slice(r.start,r.end))+'</mark>'+escape(text.slice(r.end))
  }
  const evidence=storyEvidence(book,n.id),shown=s.evidenceLimit||20
  const primary=story.origin||story.references?.[0]
  const extra=evidence.map((e,i)=>({e,i})).filter(({e})=>!e.direct||(e.kind!=='passage'&&e.ref!==primary))
  const citing=storyBacklinks(book,{type:'narrative',id:n.id}).filter(other=>other.id!==n.id)
  return `<article><small>${narrativeTypes[story.type]}</small><h3>${escape(n.title)}</h3>
    ${n.body?`<p>${passage(n.body,'body')}</p>`:''}
    ${story.state?`<dl><dt>认知状态</dt><dd>${knowledgeStates[story.state]}</dd><dt>本人判断</dt><dd>${passage(story.belief,'belief')}</dd><dt>依据</dt><dd>${passage(story.evidence,'evidence')}</dd>${story.publicStatement?`<dt>对外说法</dt><dd>${passage(story.publicStatement,'publicStatement')}</dd>`:''}</dl>`:''}
    ${story.credibility?`<p>来源可信度 · ${escape(story.credibility)}</p>`:''}${story.judgment?`<p>${escape(sourceJudgments[story.judgment])}</p>`:''}${story.stage?`<p>${hookStages[story.stage]}</p>`:''}
    ${primary?`<p>${button('original','查看依据 · '+(primary.title||primary.id),n.id)}${primary.version?`<small>记录时版本 ${escape(primary.version.slice(0,12))}</small>`:''}</p>${primary.quote?`<blockquote>${escape(primary.quote)}</blockquote>`:''}`:''}
    ${anchor?`<blockquote>${escape(anchor.quote)}</blockquote>${button('passage','跳到原句',n.id)}`:''}
    <details class="story-evidence"><summary>查看来源 · ${evidence.length}</summary>${!evidence.length?'<p>尚未登记出处。可在编辑记录时添加原文依据。</p>':''}${evidence.length&&!extra.length?'<p>直接依据见上方原文。</p>':''}${extra.slice(0,shown).map(({e,i})=>`<div><strong>${escape(e.ref.title||localReference(book,e.ref)?.title||e.ref.id)}</strong><small>${e.direct?'直接依据':escape(narrativeTypes[e.ownerType]+'「'+e.ownerTitle+'」的依据')}</small>${e.ref.quote?`<blockquote>${escape(e.ref.quote)}</blockquote>`:''}${button('read-evidence','查看原文',i)}${e.direct?'':button('record','查看关联记录',e.ownerId)}</div>`).join('')}${extra.length>shown?button('evidence-more','更多来源'):''}</details>
    ${citing.length?`<details><summary>引用本记录 · ${citing.length}</summary>${citing.map(other=>button('record',other.title,other.id)).join('')}</details>`:''}
    <div class="story-actions">${button('edit','编辑',n.id)}${button('canvas','画布定位',n.id)}${['line','object'].includes(story.type)?button('timeline','查看发展时间轴',n.id):''}${button('list','返回目录')}</div>
    <div class="story-links">${controlLinks(n,book)}</div></article>`
}
function sourcePanel(view){
  const {s,book,ctx}=view
  const controls=ctx.chapter?button('use-selection','用当前选段')+button('whole-chapter','核对整章凭据'):''
  const matched=(s.results||[]).slice(0,s.resultLimit||40).map((r,i)=>{
    const kind=r.stageId?'章节阶段':r.recordType==='event'?'剧情事件':r.recordType?narrativeTypes[r.recordType]:r.field==='brief'?'章纲':sourceNames[r.type]
    const canCreate=['world','plots','world_sources','chapters','characters','skills'].includes(r.type)
    const match=r.textMatch===false?' · 标题命中，以下为条目预览':r.previewTruncated?' · 预览已截断':r.start>0||r.end<r.body.length?' · 原文节选':''
    return `<article class="story-hit" data-source-type="${escape(r.type)}" data-source-id="${escape(r.id)}"><strong>${escape(r.title)}</strong><small>${escape(kind+match)}</small><p>${escape(r.body.slice(r.start,r.end))}</p><div class="story-actions">${button('read-hit','查看原文',i)}${button('cite','标记依据',i)}${canCreate?button('line-from-source','从原文建立线',i)+button('hook-from-source','从原文建立钩子',i)+button('event-from-source','登记为事件',i):''}${button('find-backlinks','查看引用记录',i)}</div></article>`
  }).join('')
  const links=rows=>rows.map(n=>button('record',narrativeTypes[n.story.type]+' · '+n.title,n.id)).join('')
  return `<form data-story-search>${field('term','原文关键词',s.term)}<div class="story-actions">${controls}<button type="submit" class="btn primary small">查来源</button></div></form>${s.sourcesDone?`<h3>${s.lastScope==='chapter'?'本章':'本段'}关联的取材凭据</h3>`:''}
    ${s.busy?'<p role="status" data-story-searching>正在查找来源…</p>':''}
    ${s.sourcesDone&&!s.receipts.length?'<p>所查范围没有可确认的采用记录。可以继续核对下方原文。</p>':''}
    ${s.receipts.map(r=>r.unavailable?`<p>${escape(r.title||'所查文字')}有已采用记录，原任务的取材明细暂无法读取。</p>`:`<details><summary>${escape(r.title||'已采用任务')} · ${r.rows.length} 项</summary><p>此处记录任务实际选用的资料。单句的具体依据仍需核对。</p>${r.rows.map(x=>`<p>${escape(x.title)}<small>　${escape(x.sourceType)}　${escape(x.version?.slice(0,12)||'')}</small></p>`).join('')}</details>`).join('')}
    ${s.judgments?.length?`<h3>作者已核对</h3>${s.judgments.map(n=>button('record',sourceJudgments[n.story.judgment]+' · '+n.title,n.id)).join('')}`:''}
    ${s.linked?.length?`<h3>关联的叙事记录</h3>${links(s.linked)}`:''}
    ${s.backlinks?`<section data-story-backlinks><h3>引用「${escape(s.backlinks.title)}」的记录</h3>${links(s.backlinks.rows)||'<p>尚未引用。</p>'}</section>`:''}
    ${s.results?`<h3>原文检索结果</h3>${matched||'<p>本次检索没有匹配原文，可调整关键词或登记为尚无依据。</p>'}${s.results.length>(s.resultLimit||40)?button('more-hits','显示更多结果'):s.worldNext!=null?button('more-world','更多世界书原件'):''}${button('unverified','登记尚无依据')}`:''}`
}
function speechPanel(view){
  const {book,ctx,s}=view,f=s.speech||{}
  if(!ctx.chapter)return '<p>在章节中打开认知审查，可按当时的场景时点核对人物台词。</p>'
  return `<form data-story-speech><div class="story-grid">${select('actorId','说话的人物',storyNodes(book,'object').filter(n=>n.story.category==='人物'),f.actorId,true)}${select('factId','涉及的事实',storyNodes(book,'fact'),f.factId,true)}${select('eventId','场景开始时点',eventAxis(book,{chapterId:ctx.chapter.id}),f.eventId)}${select('speechAct','言语意图',choices(speechActs),f.speechAct||'assert',true)}</div>${field('statement','待核对的原句',f.statement||selected(view)?.source||'',true,true)}<button type="submit" class="btn primary small">核对认知边界</button></form>${s.speechResult?`<p role="status">${escape(s.speechResult.reason)}</p>${s.speechResult.currentBelief?`<blockquote>${escape(s.speechResult.currentBelief)}<br>依据 · ${escape(s.speechResult.evidence)}</blockquote>`:''}`:''}`
}
function render(v){
  if(!v.host.isConnected)return
  const {s,book}=v,n=byId(book,s.focus)
  v.body.innerHTML=`<nav class="story-tabs" aria-label="叙事线索视图">${Object.entries({chapter:'本章线索',axes:'发展时间轴',all:'全部记录',sources:'查来源',speech:'认知审查'}).map(([key,label])=>`<button type="button" data-story-action="tab" data-id="${key}" aria-pressed="${s.tab===key}">${label}</button>`).join('')}</nav>
    ${s.error?`<p class="story-error" role="alert">${escape(s.error)}</p>`:''}
    ${s.draft?editor(v):n?detail(v,n):s.tab==='sources'?sourcePanel(v):s.tab==='speech'?speechPanel(v):`<div class="story-actions"><label class="sr-only" for="story-new-type">记录类型</label><select id="story-new-type" data-story-type>${options(choices(narrativeTypes),s.lastType||'event')}</select>${button('new','新增记录')}</div>${tabRows(v)}`}`
  updateOrderPreview(v.body.querySelector('[data-story-reorder]'),book,true)
}
function track(v){
  const form=v.body.querySelector('[data-story-form]'),d=v.s.draft
  if(!form||!d)return
  const f=new FormData(form),tracked=new Set()
  for(const el of form.elements){
    if(!el.name||el.closest('[data-story-picker]'))continue
    if(el.name.startsWith('link-')){
      if(!tracked.has(el.name)){d.links[el.name.slice(5)]=f.getAll(el.name).filter(Boolean);tracked.add(el.name)}
    }
    else if(el.name.startsWith('meaning-'))d.lineNotes[el.name.slice(8)]=el.value
    else if(el.name==='origin'){
      if(!el.value)d.origin=null
      else if(!d.origin||el.value!==d.origin.type+'/'+d.origin.id){
        const slash=el.value.indexOf('/'),type=el.value.slice(0,slash),id=el.value.slice(slash+1),r=v.book.records[type]?.find(r=>r.id===id)
        if(r)d.origin={id,type,title:r.title,quote:''}
      }
    }else d[el.name]=el.value
  }
}
function selected(v){
  const pick=v.ctx.selection?.()
  if(pick)v.s.selection=pick
  return pick||v.s.selection
}
async function getJson(path){
  const res=await fetch(path,{cache:'no-store'}),data=await res.json()
  if(!res.ok)throw Error(data.message||'来源暂时无法读取。')
  return data
}
async function worldHits(v,query,offset){
  const data=await getJson('/api/worldbook?'+new URLSearchParams({book:v.book.id,q:query,offset}))
  return {next:data.nextOffset,items:(data.items||[]).map(r=>{const sample=r.sample||'';return {type:'world_sources',id:r.id,title:r.title,query,body:sample,start:0,end:sample.length,version:data.worldbook?.digest||'',previewTruncated:r.previewTruncated}})}
}
async function rawEvidence(book,data){
  const res=await fetch('/api/worldbook?'+new URLSearchParams({op:'evidence',book:book.id}),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
  const result=await res.json()
  if(!res.ok)throw Error(result.message||'暂时无法核对这份原件。')
  return result
}
async function referenceForHit(v,hit){
  const ref={type:hit.type,id:hit.id,title:hit.title,field:hit.field,chapterId:hit.stageId}
  if(hit.type==='world_sources'){
    const r=await rawEvidence(v.book,{id:hit.id,term:hit.query})
    if(r.version!==hit.version)throw Error('检索后原件已更新。请重新查找并核对原句。')
    return {...ref,version:r.version,quote:r.quote||'',...(r.status==='match'?{start:r.start,end:r.end,before:r.before,after:r.after}:{})}
  }
  const start=hit.start,end=Math.min(hit.end,start+2400),body=hit.body
  if(!hit.textMatch)return {...ref,version:await textDigest(body),quote:''}
  return {...ref,version:await textDigest(body),quote:body.slice(start,end),start,end,before:body.slice(Math.max(0,start-48),start),after:body.slice(end,end+48)}
}
async function evidencePage(v,p,hit,offset){
  let page
  if(hit.type==='world_sources'){
    if(offset==null){
      const match=await rawEvidence(v.book,{id:hit.id,term:hit.query})
      if(match.version!==hit.version)throw Error('检索后原件已更新。请重新查找并核对原句。')
      offset=match.start??0
    }
    const raw=await getJson('/api/worldbook?'+new URLSearchParams({op:'entry',book:v.book.id,id:hit.id,offset}))
    if(raw.sourceDigest!==hit.version)throw Error('检索后原件已更新。请重新查找并核对原句。')
    page={body:raw.body,version:raw.sourceDigest,page:offset,next:raw.nextOffset}
  }else{
    const doc=localReference(v.book,{type:hit.type,id:hit.id,chapterId:hit.stageId,field:hit.field})
    if(!doc)throw Error('来源已归档，请重新检索。')
    const at=offset??Math.floor(hit.start/12000)*12000
    page={body:doc.body.slice(at,at+12000),version:await textDigest(doc.body),page:at,next:at+12000<doc.body.length?at+12000:null}
  }
  if(v.s.draft?.picker!==p||p.hit!==hit)return
  p.source={...page,title:hit.title,type:hit.type,id:hit.id,field:hit.field,chapterId:hit.stageId}
}
async function openEvidence(v,reference){
  const {s}=v,tab=s.tab,focus=s.focus,query=s.querySerial,intent=s.evidenceIntent=Symbol()
  const current=()=>{
    const host=document.querySelector('[data-narrative-studio]'),live=host&&sessions.get(host)
    return live?.s===s && live.ctx.chapter?.id===v.ctx.chapter?.id && s.tab===tab && s.focus===focus &&
      s.querySerial===query && !s.draft && s.evidenceIntent===intent ? live : null
  }
  let ref,location
  try{
    ref=await reference
    const live=current()
    if(!live)return
    const doc=ref.type==='world_sources'?null:localReference(live.book,ref)
    location=ref.type==='world_sources'?await rawEvidence(live.book,{id:ref.id,ref}):await locateReference(ref,doc?.body)
  }catch(error){if(current())throw error;return}
  const live=current()
  if(!live)return
  if(location.status==='missing')throw Error('来源已归档。记录中保留了原引文。')
  if(location.status==='changed')throw Error('来源已改写，找不到记录时的原句。原引文仍可在记录内核对。')
  if(location.status==='ambiguous')throw Error('当前版本有多处相同原句，无法唯一定位。请核对并重新绑定。')
  if(ref.type==='narrative'){
    v.s.focus=ref.id;v.s.evidenceText={id:ref.id,field:ref.field||'body',quote:ref.quote,start:location.start,end:location.end}
    render(live);live.body.querySelector('mark')?.scrollIntoView({block:'nearest'});return
  }
  if(ref.type==='chapters'&&!['brief','scene.brief'].includes(ref.field)){live.ctx.openPassage?.(ref.id,location.start,location.end);return}
  live.ctx.openSource?.({...ref,start:location.start,end:location.end})
}
async function querySources(v,pending){
  const {s,book,ctx}=v,chapter=ctx.chapter
  const request=pending||{query:v.body.querySelector('[name=term]').value.trim(),pick:s.whole?null:selected(v),taskReceipts:new Map()}
  const {query,pick}=request
  const serial=++s.querySerial
  if(!pending)s.term=query
  Object.assign(s,{pendingQuery:request,error:'',busy:true,results:null,worldNext:null,backlinks:null,resultLimit:40,
    receipts:[],judgments:[],linked:[],sourcesDone:false})
  render(v)
  const rows=searchLocalSources(book,chapter,query),receipts=[],judgments=[],linked=new Map()
  const remote=await Promise.allSettled([
    (async()=>{
      if(!query)return
      // A library refresh rebuilds local rows against the latest book. Only a
      // change of archive or revision requires another remote text search.
      const {bookId=book.id,digest=''}=book.worldbookVersion||{}
      if(!request.worldPage||request.archive!==bookId||request.digest!==digest){
        request.archive=bookId;request.digest=digest;request.worldPage=worldHits(v,query,0)
      }
      const page=await request.worldPage
      rows.push(...page.items)
      if(serial===s.querySerial){s.worldNext=page.next;s.worldQuery=query}
    })(),
    (async()=>{if(!chapter)return;for(const span of await sourceSpans(chapter,pick)){
      try{
        if(!request.taskReceipts.has(span.taskId))request.taskReceipts.set(span.taskId,getJson('/api/collaboration?'+new URLSearchParams({receipt:1,id:span.taskId})))
        const data=await request.taskReceipts.get(span.taskId)
        receipts.push(data.receipt?{title:data.title,rows:data.receipt.manifest.filter(r=>r.summaryLength>0)}:{unavailable:true,title:data.title})
      }catch{receipts.push({unavailable:true})}
    }})(),
    (async()=>{if(!chapter)return;for(const n of storyNodes(book,'citation')){
      if((n.story.anchor?.chapterId||n.story.chapterId)!==chapter.id)continue
      if(!pick){judgments.push(n);continue}
      if(!n.story.anchor)continue
      const p=await locatePassage(book,n.story.anchor)
      if(p.start!=null&&p.start<pick.end&&p.end>pick.start)judgments.push(n)
    }})(),
    (async()=>{if(chapter)for(const n of await chapterStoryLinks(book,chapter,pick))linked.set(n.id,n)})()
  ])
  if(serial!==s.querySerial)return
  s.pendingQuery=null;s.busy=false
  if(s.tab!=='sources')return
  s.results=rows;s.receipts=receipts;s.judgments=judgments;s.linked=[...linked.values()];s.sourcesDone=!!chapter;s.lastScope=pick?'selection':'chapter'
  s.error=remote.filter(r=>r.status==='rejected').map(r=>r.reason.message).join('　')
  render(v)
}
async function readReference(v,r){
  await openEvidence(v,referenceForHit(v,r))
}
export function openNarrativeDirectory(bookId){
  const host=document.querySelector('[data-narrative-studio]'),v=host&&sessions.get(host)
  if(!v||v.book.id!==bookId)return false
  if(v.s.draft?.dirty&&!confirm('放弃当前记录的未保存修改？'))return false
  Object.assign(v.s,{open:true,tab:'all',focus:'',draft:null,error:''});host.open=true;render(v);host.scrollIntoView({block:'nearest'});return true
}
export function openNarrativeNode(bookId,id){
  const host=document.querySelector('[data-narrative-studio]'),v=host&&sessions.get(host)
  if(!v||v.book.id!==bookId||!byId(v.book,id))return false
  if(v.s.draft?.dirty&&!confirm('放弃当前记录的未保存修改？'))return false
  v.s.open=true;host.open=true;v.s.focus=id;v.s.draft=null;v.s.error='';render(v);host.scrollIntoView({block:'nearest'});return true
}
export function openPassageTrace(host,selection){
  const v=sessions.get(host);if(!v||!selection)return
  if(v.s.draft?.dirty&&!confirm('放弃当前记录的未保存修改？'))return
  Object.assign(v.s,{open:true,tab:'sources',focus:'',draft:null,error:'',term:selection.source.slice(0,120),selection,whole:false})
  host.open=true;render(v);void querySources(v).catch(e=>{v.s.error=e.message;render(v)});host.scrollIntoView({block:'nearest'})
}
export function openNarrativeSelection(host,selection){
  const v=sessions.get(host);if(!v||!selection)return
  if(v.s.draft?.dirty&&!confirm('放弃当前记录的未保存修改？'))return
  Object.assign(v.s,{open:true,tab:'chapter',focus:'',draft:null,error:'',selection,pendingAnchor:selection})
  host.open=true;render(v);host.scrollIntoView({block:'nearest'});v.body.querySelector('[data-story-type]')?.focus({preventScroll:true})
}
export function mountNarrative(host,book,ctx={}){
  if(!host||!book)return
  if(!views.has(book.id))views.set(book.id,{...defaultState(),querySerial:0})
  const s=views.get(book.id)
  if(s.chapterId!==ctx.chapter?.id){s.selection=null;s.pendingAnchor=null;s.whole=false;s.results=null;s.receipts=[];s.judgments=[];s.linked=[];s.backlinks=null;s.sourcesDone=false;s.speech=null;s.speechResult=null;s.pendingQuery=null;s.busy=false;s.querySerial++;s.chapterId=ctx.chapter?.id}
  sessions.get(host)?.life.abort()
  const life=new AbortController(),opts={signal:life.signal}
  const v={host,book,ctx,s,life,body:host.querySelector('[data-story-body]')}
  sessions.set(host,v);host.open=s.open
  host.addEventListener('toggle',()=>{s.open=host.open;if(host.open)render(v)},opts)
  if(s.open)render(v)
  if(s.busy&&s.pendingQuery&&s.tab==='sources'&&!s.focus&&!s.draft)void querySources(v,s.pendingQuery)
  function filterLinks(e){
    const role=e.target.dataset.linkSearch
    s.draft.linkQueries??={};s.draft.linkQueries[role]=e.target.value
    if(!e.isComposing){track(v);render(v);v.body.querySelector('[data-link-search="'+role+'"]')?.focus({preventScroll:true})}
  }
  host.addEventListener('compositionend',e=>{if(e.target.hasAttribute('data-link-search'))filterLinks(e)},opts)
  host.addEventListener('input',e=>{
    if(e.target.hasAttribute('data-link-search')){filterLinks(e);return}
    if(e.target.closest('[data-story-form]')&&!e.target.closest('[data-story-picker]')){s.draft.dirty=true;track(v)}
    if(e.target.name==='term')s.term=e.target.value
  },opts)
  host.addEventListener('keydown',e=>{
    if(e.key!=='Enter'||e.isComposing||e.keyCode===229)return
    if(e.target.name==='evidenceQuery'){e.preventDefault();v.body.querySelector('[data-story-action=find-evidence]')?.click()}
    else if(e.target.hasAttribute('data-link-search'))e.preventDefault()
  },opts)
  host.addEventListener('change',e=>{
    const orderForm=e.target.closest('[data-story-reorder]')
    if(orderForm){updateOrderPreview(orderForm,book,e.target.name==='chapter');return}
    if(['axis','filterLine','compareLine','filterObject'].includes(e.target.name)){s[e.target.name]=e.target.value;if(!s.axis)s.axis='story';render(v)}
    else if(e.target.matches('[data-story-type]'))s.lastType=e.target.value
    else {track(v);if(e.target.type==='checkbox'&&e.target.name.startsWith('link-')){
      const {name,value}=e.target;render(v)
      Array.from(v.body.querySelectorAll('input[type=checkbox]')).find(el=>el.name===name&&el.value===value)?.focus({preventScroll:true})
    }}
  },opts)
  host.addEventListener('pointerdown',()=>{if(ctx.selection?.())s.selection=ctx.selection()},opts)
  host.addEventListener('submit',async e=>{
    e.preventDefault();const f=e.target
    try{
      if(f.matches('[data-story-registry]')){const fields=new FormData(f);s.registryTerm=fields.get('registryTerm');s.registryType=fields.get('registryType');s.registryLimit=40;render(v);return}
      if(f.matches('[data-story-reorder]')){
        const fields=new FormData(f),chapterId=fields.get('chapter'),beforeId=fields.get('before')
        const moved=book.chapters.find(ch=>ch.id===chapterId),following=book.chapters.find(ch=>ch.id===beforeId)
        reorderChapter(book,chapterId,beforeId)
        s.orderReceipt=(following?`阅读顺序已调为「${moved.title}」在「${following.title}」之前。`:`「${moved.title}」已移至卷末。`)+'人物知情仍按故事时点判断。'
        ctx.save?.(true);render(v);return
      }
      if(f.matches('[data-story-search]')){await querySources(v);return}
      if(f.matches('[data-story-speech]')){s.speech=Object.fromEntries(new FormData(f));s.speechResult=reviewStorySpeech(book,{...s.speech,chapterId:ctx.chapter.id});render(v);return}
      if(!f.matches('[data-story-form]'))return
      track(v);const d=s.draft
      if(d.id&&d.base!==recordVersion(book,d.id))throw Error('原记录或连线已改变。请留下当前草稿，核对新版本后重新编辑。')
      if(d.origin&&!d.origin.version&&d.origin.type!=='world_sources'){const record=book.records[d.origin.type]?.find(r=>r.id===d.origin.id);if(record)d.origin.version=await textDigest(record.body||'')}
      if(d.type==='citation'&&!d.chapterId)d.chapterId=ctx.chapter?.id
      const id=saveStoryNode(book,d);s.focus=id;s.draft=null;s.error='';ctx.save?.();render(v)
    }catch(error){s.error=error.message;render(v)}
  },opts)
  host.addEventListener('click',async e=>{
    const b=e.target.closest('[data-story-action]');if(!b)return
    const act=b.dataset.storyAction,id=b.dataset.id,n=byId(book,id);s.error=''
    try{
      if(act==='tab'){if(s.draft?.dirty&&!confirm('放弃当前记录的未保存修改？'))return;if(s.tab==='sources'&&id!==s.tab){s.querySerial++;s.pendingQuery=null;s.busy=false}s.tab=id;s.focus='';s.draft=null;s.pendingAnchor=null}
      if(act==='new'){s.lastType=v.body.querySelector('[data-story-type]').value;s.draft=draftFrom(book,s.lastType);if(s.pendingAnchor){s.draft.anchor=await capturePassage(ctx.chapter,s.pendingAnchor);s.pendingAnchor=null}}
      if(act==='edit')s.draft=draftFrom(book,n.story.type,n.id)
      if(act==='cancel')s.draft=null
      if(act==='record'){s.focus=id;s.evidenceText=null;s.evidenceLimit=20}
      if(act==='registry-more')s.registryLimit=(s.registryLimit||40)+40
      if(act==='evidence-more')s.evidenceLimit=(s.evidenceLimit||20)+20
      if(act==='timeline'){s.tab='axes';s.focus='';s.filterLine=n.story.type==='line'?id:'';s.filterObject=n.story.type==='object'?id:'';s.compareLine=''}
      if(act==='list')s.focus=''
      if(act==='capture'){track(v);s.draft.anchor=await capturePassage(ctx.chapter,selected(v))}
      if(act==='clear-anchor'){track(v);s.draft.anchor=null}
      if(act==='canvas'){ctx.openCanvas?.(id);return}
      if(act==='original'){await openEvidence(v,n.story.origin||n.story.references?.[0]);return}
      if(act==='read-evidence'){const item=storyEvidence(book,s.focus)[Number(id)];if(!item)throw Error('引用记录发生变化，请重新打开。');await openEvidence(v,item.ref);return}
      if(act==='passage'){const p=await locatePassage(book,anchors(n));if(p.start==null)throw Error('原句已修改或有多个相同位置，请在章节中重选并绑定。');ctx.openPassage?.(p.chapterId,p.start,p.end);return}
      if(act==='use-selection'){const pick=selected(v);if(!pick)throw Error('先选中本章要核对的文字。');s.whole=false;s.term=pick.source.slice(0,120)}
      if(act==='whole-chapter'){s.whole=true;s.term='';render(v);await querySources(v);return}
      if(act==='read-hit'){await readReference(v,s.results[Number(id)]);return}
      if(act==='find-backlinks'){
        const r=s.results[Number(id)]
        s.backlinks={title:r.title,rows:storyBacklinks(book,{type:r.type,id:r.id,chapterId:r.stageId,field:r.field})}
        render(v);v.body.querySelector('[data-story-backlinks]')?.scrollIntoView({block:'nearest'});return
      }
      if(act==='more-hits')s.resultLimit=(s.resultLimit||40)+40
      if(act==='more-world'&&s.worldNext!=null){
        const start=s.worldNext,serial=s.querySerial,page=await worldHits(v,s.worldQuery,start)
        if(serial!==s.querySerial||s.worldNext!==start)return
        s.results.push(...page.items);s.worldNext=page.next
      }
      if(['line-from-source','event-from-source','hook-from-source','cite'].includes(act)){
        const r=s.results[Number(id)],type=act==='cite'?'citation':act==='event-from-source'?'event':act==='hook-from-source'?'hook':'line'
        const origin=await referenceForHit(v,r)
        if(!v.host.isConnected)return
        s.draft=draftFrom(book,type,'',origin)
        if(act==='cite'&&!s.whole&&selected(v))s.draft.anchor=await capturePassage(ctx.chapter,selected(v))
      }
      if(act==='unverified'){
        s.draft=draftFrom(book,'citation');s.draft.judgment='unsupported';s.draft.title=s.term||'待核对的叙述'
        if(!s.whole&&selected(v))s.draft.anchor=await capturePassage(ctx.chapter,selected(v))
      }
      if(['start-evidence','close-evidence','find-evidence','select-evidence','next-page','previous-page','add-evidence','add-entry','more-evidence','remove-evidence'].includes(act)){
        track(v)
        const d=s.draft,p=d.picker
        if(act==='start-evidence')d.picker={query:'',hits:null,serial:0}
        if(act==='close-evidence')delete d.picker
        if(act==='remove-evidence'){d.references.splice(Number(id),1);d.dirty=true}
        if(act==='find-evidence'){
          const serial=++p.serial
          p.query=v.body.querySelector('[name=evidenceQuery]').value.trim()
          if(!p.query)throw Error('输入条目名、记录名或原文关键词。')
          p.source=null;p.hit=null;p.count=30;p.next=null
          const rows=searchLocalSources(book,ctx.chapter,p.query).filter(r=>!(r.type==='narrative'&&r.id===d.id))
          let remote
          try{remote=await worldHits(v,p.query,0)}catch(e){s.error=e.message}
          if(!v.host.isConnected||d.picker!==p||p.serial!==serial)return
          p.hits=[...rows,...remote?.items||[]];p.next=remote?.next
        }
        if(act==='more-evidence'){
          if(p.count>=p.hits.length&&p.next!=null){const start=p.next,res=await worldHits(v,p.query,start);if(d.picker!==p||p.next!==start)return;p.hits.push(...res.items);p.next=res.next}
          p.count+=30
        }
        if(act==='select-evidence'){p.hit=p.hits[Number(id)];await evidencePage(v,p,p.hit)}
        if(act==='next-page'||act==='previous-page')await evidencePage(v,p,p.hit,act==='next-page'?p.source.next:Math.max(0,p.source.page-12000))
        if(act==='add-evidence'||act==='add-entry'){
          const src=p.source,box=v.body.querySelector('[data-evidence-text]'),a=box.selectionStart,b=box.selectionEnd
          const ref={type:src.type,id:src.id,title:src.title,chapterId:src.chapterId,field:src.field,version:src.version,quote:''}
          if(act==='add-evidence'){
            if(a===b||b-a>2400||!src.body.slice(a,b).trim())throw Error('请在原文中选中 1 至 2400 字的引文。')
            Object.assign(ref,{quote:src.body.slice(a,b),start:src.page+a,end:src.page+b,before:src.body.slice(Math.max(0,a-48),a),after:src.body.slice(b,b+48)})
          }
          if([d.origin,...d.references||[]].some(r=>r&&sameStoryReference(r,ref)))throw Error('这项依据已登记。')
          d.references=[...d.references||[],ref];d.dirty=true;delete d.picker
        }
      }
      render(v)
    }catch(error){s.error=error.message;render(v)}
  },opts)
}
