import {textDigest,editorText,editorOffset,manuscriptSelection} from './manuscript.js'
import {worldLocations,worldStudioSources,searchWorldProject,worldRelationEdge} from './world-navigation.js'

const endpoint='/api/world-references'
const esc=value=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[ch])
const select=(name,label,opts)=>`<label class="wp-field"><span>${label}</span><select name="${name}">${opts.map(([id,text])=>`<option value="${esc(id)}">${esc(text)}</option>`).join('')}</select></label>`
const input=(name,label,max=240)=>`<label class="wp-field"><span>${label}</span><input name="${name}" maxlength="${max}" required></label>`
const btn=(key,label,style='outline')=>`<button type="button" class="btn ${style}" data-wr="${key}">${label}</button>`
const nature={fact:'客观事实',belief:'人物观点',record:'文献记载',legend:'地方传闻',hypothesis:'待证推测'}
const status={new:'可新增',same:'相同',changed:'新版有变',retired:'新版已撤下'}
async function api(query,body){
  const response=await fetch(endpoint+(query?'?'+new URLSearchParams(query):''),body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{cache:'no-store'})
  const data=await response.json()
  if(!response.ok)throw Error(data.message||'请求未完成，请重试。')
  return data
}
function modal(title){
  const root=document.createElement('dialog')
  root.className='wr-dialog';root.setAttribute('aria-label',title)
  root.innerHTML=`<header><h2>${esc(title)}</h2>${btn('close','关闭','plain')}</header><div class="wr-main"></div><p data-wr-status role="status">正在读取…</p>`
  document.body.append(root);root.showModal()
  root.addEventListener('close',()=>root.remove(),{once:true})
  const body=root.querySelector('.wr-main'),note=root.querySelector('[data-wr-status]')
  const close=root.querySelector('[data-wr=close]')
  close.onclick=()=>{if(!s.busy)root.close()}
  root.addEventListener('cancel',e=>{if(s.busy)e.preventDefault()})
  const s={root,body,note,busy:false,show:html=>{body.innerHTML=html;note.textContent=''},
    async run(action){
      if(s.busy)return
      s.busy=true;body.inert=true;close.disabled=true;note.textContent='正在处理…'
      try{await action()}catch(error){note.textContent=error.message}
      finally{s.busy=false;body.inert=false;close.disabled=false}
    },
    value:n=>body.querySelector('[name="'+n+'"]')?.value||'',
    check:n=>Array.from(body.querySelectorAll('[name="'+n+'"]:checked'),e=>e.value)}
  return s
}
async function projects(bookId){
  const choices=[];let offset=0,page
  do{
    page=await api({...(bookId?{book:bookId}:{}),offset})
    choices.push(...page.projects.map(p=>({id:p.id,title:p.title})));offset=page.nextOffset
  }while(offset!==null)
  return [...choices,...page.grants.map(g=>({id:g.projectId,title:g.title+'（获准版本）',grantId:g.grantId}))]
}
function filterRows(host){
  host.querySelector('[data-wr-filter]')?.addEventListener('input',e=>{
    const q=e.target.value.trim().toLocaleLowerCase()
    for(const row of host.querySelectorAll('.wr-check'))row.hidden=q&&!row.textContent.toLocaleLowerCase().includes(q)
  })
}
const transferNames={new:'未处理',processed:'已处理',projectEdited:'已处理 · 项目内已编辑',sourceChanged:'来源有变化 · 请核对',conflict:'项目和来源都已改 · 请核对',unverified:'既有同编号条目 · 无可核实的提取基线',removed:'已处理 · 原书已移除'}
const materialLabels={title:'名称',body:'正文',category:'分类',aliases:'别名',rule:'激活方式',pattern:'匹配词',priority:'优先级',enabled:'启用状态',referenceActivation:'原件规则'}
function comparisonRow(row,bookId){
  if(!bookId)return ''
  const changed=row.changedFields||[],fields=changed.map(k=>materialLabels[k]||k).join('、')
  const excerpt=row.oldSample===undefined?'':'<p>首处差异从第 '+(row.start+1)+' 字符开始</p><p>本书　'+esc(row.oldSample)+'</p><p>新版　'+esc(row.newSample)+'</p>'
  const diff=changed.length?'<details><summary>比较变化 · '+esc(fields)+'</summary>'+excerpt+'<button type="button" class="btn plain small" data-wr="compare-full" data-id="'+esc(row.id)+'">逐项核对全文</button></details>':''
  const links=(row.impactRecords||[]).map(it=>{
    const args=it.kind==='stage'?{view:'world',record:row.recordId,stage:it.id}:{view:it.kind==='canvas'?'canvas':'writing',inspect:it.id}
    return '<a target="_blank" rel="noopener" href="#'+esc(new URLSearchParams({book:bookId,...args}).toString())+'">'+esc(it.label)+'</a>'
  })
  return diff+(links.length?'<details><summary>查看受影响的记录 · '+links.length+'</summary>'+links.map(l=>'<p>'+l+'</p>').join('')+'</details>':'')
}
function checks(rows,bookId=''){
  const all=rows.filter(r=>r.change!=='retired'&&(!r.transfer||r.transfer==='new'))
  return `<label class="wp-field"><span>筛选条目</span><input type="search" data-wr-filter></label><div class="wp-actions">${btn('select-all','勾选筛选结果','plain small')}${btn('clear','清除勾选','plain small')}</div><div class="wr-list">${rows.map(r=>`<div class="wr-check"><label><input type="checkbox" name="${r.change==='retired'?'detach':'selected'}" value="${esc(r.id)}" ${r.transfer?(r.transfer==='new'?'checked':'disabled'):''}>${esc(r.title)} <small>${esc(transferNames[r.transfer]||status[r.change]||r.kind)}${r.before?' · '+esc(r.before):''}</small></label>${r.change==='retired'?'<small>解除关联后保留为本书资料。</small>':''}${r.overridden?'<small>本书已作修改；默认保留。</small><label><input type="checkbox" name="replace" value="'+esc(r.id)+'">改用新版设定</label>':''}${comparisonRow(r,bookId)}</div>`).join('')}</div><small>${all.length} 项可选</small>`
}
export function openWorldReferences(bookId,sync={}){
  const s=modal('本书与独立世界'),state={choices:[],versions:[],idx:0,versionId:''}
  const source=()=>state.choices[state.idx]
  const args=()=>({bookId,projectId:source()?.id,grantId:source()?.grantId||'',versionId:state.versionId})
  async function chooser(){
    state.choices=await projects(bookId)
    s.show(`${state.choices.length?select('world','引用哪个世界',state.choices.map((c,i)=>[i,c.title])):''}<div data-wr-versions></div>
    <div class="wp-actions">${state.choices.length?btn('preview','预览版本与影响','primary'):''}${btn('extract','从本书提取世界')}${btn('request','生成共享接收码','plain')}</div><div data-wr-details></div>`)
    if(state.choices.length)await loadVersions()
  }
  async function loadVersions(){
    state.idx=Number(s.value('world'))||0
    const data=await api({projectId:source().id,...(source().grantId?{grantId:source().grantId}:{})})
    state.versions=data.versions
    s.body.querySelector('[data-wr-versions]').innerHTML=state.versions.length?select('version','固定到命名快照',state.versions.map(v=>[v.id,v.title])):'<p>先在世界项目的「版本」保存一份快照。</p>'
    s.body.querySelector('[data-wr-details]').replaceChildren();state.preview=null
    s.body.querySelector('[data-wr="preview"]').disabled=!state.versions.length
  }
  async function showExtraction(targetProjectId=''){
    await sync.before?.()
    const plan=await api(null,{action:'previewExtract',bookId,targetProjectId})
    state.extract=plan;state.extractTarget=targetProjectId;state.newProject=crypto.randomUUID();state.batchId=crypto.randomUUID()
    const files=Object.values(plan.files||{}).filter(f=>f.provided!==false)
    const chooser=select('extractTarget','提取到',[['','新建独立世界'],...plan.targets.map(p=>[p.id,p.title])])
    const counts='已处理 '+plan.handled+' 项，未处理 '+plan.remaining+' 项'+(plan.needsReview?'，需核对 '+plan.needsReview+' 项':'')+'。'
    s.show(chooser+(targetProjectId?'':input('title','新世界名称'))+'<p>'+counts+'</p>'+
      (targetProjectId?'<p>续批只追加勾选的新条目。来源变动和已有修改可在 <a href="#view=worlds&amp;world='+encodeURIComponent(targetProjectId)+'" data-open-target>目标世界</a> 中核对。</p>':'')+
      (files.length?'<p>随项目保存原件：'+esc(files.map(f=>f.name).join('、'))+'</p>':'')+checks(plan.rows)+
      (plan.remaining?btn('confirm-extract',targetProjectId?'提取所选条目到此世界':'创建独立世界副本','primary'):'')+btn('back','返回','plain'))
    s.body.querySelector('[name=extractTarget]').value=targetProjectId
    if(!targetProjectId)s.body.querySelector('[name=title]').value=plan.bookTitle+' · 世界设定'
    const jump=s.body.querySelector('[data-open-target]');if(jump)jump.onclick=()=>s.root.close()
    filterRows(s.body)
  }
  s.body.onchange=e=>{if(e.target.name==='extractTarget'){void s.run(()=>showExtraction(e.target.value));return}if(e.target.name==='world')void s.run(loadVersions);if(e.target.name==='version'){s.body.querySelector('[data-wr-details]').replaceChildren();state.preview=null}}
  s.body.onclick=e=>{
    const k=e.target.closest('[data-wr]')?.dataset.wr
    if(k==='select-all'||k==='clear'){
      for(const row of s.body.querySelectorAll('.wr-check'))if((!row.hidden||k==='clear')&&!row.querySelector('input').disabled)row.querySelector('input').checked=k==='select-all'
      return
    }
    if(!k)return
    void s.run(async()=>{
      if(k==='back'){await chooser();return}
      if(k==='request'){const data=await api(null,{action:'requestShare'});s.show('<p>将此一次性接收码交给世界作者。作者可在世界项目的「版本」里指定一个快照供你引用。接收码 24 小时有效。</p><input readonly value="'+esc(data.code)+'" aria-label="共享接收码">'+btn('back','返回'));return}
      if(k==='preview'){
        state.versionId=s.value('version');await sync.before?.()
        state.preview=await api(null,{action:'preview',...args()})
        const host=s.body.querySelector('[data-wr-details]')
        host.innerHTML=`<p>本次只调整勾选条目。各书分别固定版本；已有待审稿和冻结任务沿用原资料。</p>${source().grantId?'':select('follow','后续版本',['保持原有设置','固定所选版本','跟随新留档，提示我审阅升级'].map((label,i)=>[i,label]))}${checks(state.preview.rows,bookId)}${btn('apply','确认引用所选条目','primary')}`
        filterRows(host);s.note.textContent='';return
      }
      if(k==='compare-full'){
        const id=e.target.closest('[data-wr]').dataset.id
        const result=await api(null,{action:'compareEntry',...args(),entryId:id,ifRevision:state.preview.revision})
        const full=modal('书内与固定版本全文对照')
        const val=v=>v===null?'（空）':typeof v==='object'?JSON.stringify(v,null,2):String(v)
        full.show(Object.keys(materialLabels).filter(key=>JSON.stringify(result.before[key])!==JSON.stringify(result.after[key])).map(key=>
          '<h3>'+materialLabels[key]+'</h3><p>本书</p><pre class="wp-body">'+esc(val(result.before[key]))+'</pre><p>新版</p><pre class="wp-body">'+esc(val(result.after[key]))+'</pre>').join(''))
        s.note.textContent='';return
      }
      if(k==='apply'){
        const selected=s.check('selected')
        const follow=s.value('follow')
        const result=await api(null,{action:'apply',...args(),...(follow==='1'||follow==='2'?{follow:follow==='2'}:{}),ifRevision:state.preview.revision,selected,replaceOverrides:s.check('replace').filter(id=>selected.includes(id)),detachRetired:s.check('detach')})
        sync.afterReference?.();s.show('<p>已保存 '+result.count+' 项引用。解除关联 '+result.detached+' 项。</p>'+btn('back','返回'));return
      }
      if(k==='extract'){await showExtraction();return}
      if(k==='confirm-extract'){
        const data=await api(null,{action:'extract',bookId,ifRevision:state.extract.revision,digest:state.extract.digest,newProjectId:state.newProject,
          title:s.value('title'),selected:s.check('selected'),targetProjectId:state.extractTarget,targetRevision:state.extract.targetRevision,batchId:state.batchId})
        s.show('<p>已复制 '+data.count+' 项。</p><a href="#view=worlds&amp;world='+encodeURIComponent(data.project)+'">打开独立世界</a>');s.body.querySelector('a').onclick=()=>s.root.close()
      }
    })
  }
  void s.run(chooser)
}

export function openWorldSharing(project,versions){
  const s=modal('共享命名快照')
  async function show(){
    const data=await api({projectId:project.id,shares:1})
    s.show((versions.length?select('version','允许引用的版本',versions.map(v=>[v.id,v.title]))+input('code','对方账号生成的一次性接收码')+btn('share','授予此版本的引用权','primary'):'<p>请先保存命名快照。</p>')+
      '<p>仅开放此快照中的已确认条目。撤销后无法再次读取；已被对方接纳进作品的材料随该作品保留。</p>'+
      data.shares.map(g=>`<div class="wr-check">${esc(g.title)} · ${g.revoked?'已撤销':'有效'} ${g.revoked?'':`<button type="button" class="btn plain small" data-wr="revoke" data-id="${esc(g.id)}">撤销授权</button>`}</div>`).join(''))
  }
  s.body.onclick=e=>{const b=e.target.closest('[data-wr]');if(!b)return;void s.run(async()=>{
    if(b.dataset.wr==='share')await api(null,{action:'share',projectId:project.id,versionId:s.value('version'),code:s.value('code')})
    if(b.dataset.wr==='revoke')await api(null,{action:'revokeShare',projectId:project.id,grantId:b.dataset.id})
    await show()
  })}
  void s.run(show)
}
export function openWorldBranch(project,version,navigate){
  const s=modal('从命名快照派生世界'),newProjectId=crypto.randomUUID()
  s.show('<p>'+esc(project.title+' · '+version.title)+'</p>'+input('title','新分支名称')+btn('create-branch','创建独立分支','primary'))
  s.body.querySelector('[name=title]').value=project.title+' · 分支'
  s.body.onclick=e=>{if(!e.target.closest('[data-wr=create-branch]'))return;void s.run(async()=>{
    const out=await api(null,{action:'branch',projectId:project.id,versionId:version.id,newProjectId,title:s.value('title')})
    s.root.close();navigate(out.projectId)
  })}
}
export async function showWorldReferenceUpdates(host,bookId){
  if(!host)return
  try{
    const {updates}=await api({book:bookId,updates:1})
    if(host.isConnected)host.textContent=updates.map(u=>u.projectTitle+'有新留档「'+u.title+'」，'+u.count+' 项可核对升级。').join(' ')
  }catch(error){if(host.isConnected)host.textContent=error.message}
}

export async function openWorldPassage(book,chapter,textarea,{before,notify}={}){
  const original=chapter?.manuscript,selected=manuscriptSelection(textarea,original)
  if(!book||!selected){notify?.('请先在正文中框选一段文字。');return}
  const {start,end,source:quote}=selected
  if(quote.length>12000){notify?.('一次最多选择 12000 个字符。');return}
  const s=modal('从章节原句提出世界设定'),proposalId=crypto.randomUUID(),digest=await textDigest(original)
  let options
  void s.run(async()=>{
    await before?.();options=(await projects(book.id)).filter(p=>!p.grantId)
    if(!options.length){s.show('<p>请先创建自己可编辑的独立世界。</p>');return}
    const heads=await Promise.all(options.slice(0,1).map(p=>fetch('/api/world-projects?id='+encodeURIComponent(p.id)).then(r=>r.json())))
    options[0].revision=heads[0].project.revision
    s.show('<blockquote>'+esc(quote)+'</blockquote>'+select('project','接收提案的世界',options.map((p,i)=>[i,p.title]))+input('title','条目标题')+
      select('nature','如何理解这句陈述',[['belief',nature.belief],['legend',nature.legend],['hypothesis',nature.hypothesis],['record',nature.record],['fact',nature.fact]])+
      '<label class="wp-field">拟议设定<textarea name="body" rows="5">'+esc(quote)+'</textarea></label>'+btn('send','送入世界项目待审区','primary'))
  })
  s.body.onchange=e=>{if(e.target.name==='project')void s.run(async()=>{const p=options[Number(s.value('project'))],r=await fetch('/api/world-projects?id='+encodeURIComponent(p.id));p.revision=(await r.json()).project.revision;s.note.textContent=''})}
  s.body.onclick=e=>{if(!e.target.closest('[data-wr=send]'))return;void s.run(async()=>{
    const p=options[Number(s.value('project'))]
    await api(null,{action:'passage',bookId:book.id,chapterId:chapter.id,start,end,quote,digest,projectId:p.id,ifRevision:p.revision,
      proposalId,title:s.value('title'),nature:s.value('nature'),body:s.value('body')})
    s.show('<p>已送入「'+esc(p.title)+'」的提案审核，附有原句与章稿版本。</p>')
  })}
}
export function citationLink(projectId,entry){
  const c=entry?.citation
  if(!c)return ''
  const params=new URLSearchParams({view:'writing',book:c.bookId,chapter:c.chapterId,wrProject:projectId,wrEntry:entry.id})
  return `<p><a href="#${esc(params.toString())}">返回依据原句</a></p>`
}
export function openPinnedWorldEntry(bookId,recordId){
  const s=modal('所引世界版本')
  void s.run(async()=>{
    const data=await api({book:bookId,pinnedEntry:recordId})
    const e=data.entry
    s.show('<p>'+esc(data.projectTitle)+' · '+esc(data.versionTitle)+'（固定版本）</p><h3>'+esc(e.title)+'</h3><p class="wp-body">'+esc(e.body)+'</p>'+
      '<p>'+[e.category,e.scope,e.time].filter(Boolean).map(esc).join(' · ')+'</p>'+
      (data.owner?btn('snapshot','查看这一版的画布位置','plain'):''))
    s.note.textContent=''
    const button=s.body.querySelector('[data-wr=snapshot]')
    if(button)button.onclick=async()=>s.run(async()=>{
      const url='/api/world-projects?'+new URLSearchParams({id:data.projectId,versionId:data.versionId})
      const response=await fetch(url,{headers:{'X-World-Canvas-Sources':'1'},cache:'no-store'})
      if(!response.ok)throw Error('固定版本目前不可读取。')
      const {project}=await response.json();s.root.close()
      openWorldSnapshot(project,data.versionTitle,'world',e.id)
    })
  })
}
export function openBookUses(projectId,entryId){
  const s=modal('我的小说中的引用')
  void s.run(async()=>{
    const data=await api({projectId,bookUses:entryId})
    s.show(data.books.length?data.books.map(r=>'<p><a href="#'+esc(new URLSearchParams({view:'world',book:r.bookId,record:r.recordId}).toString())+'">'+esc(r.bookTitle+' · '+r.title)+'</a><small>　'+esc(r.versionTitle)+'</small></p>').join(''):'<p>你的在架小说中尚未引用这一条目。</p>')
    s.body.onclick=e=>{if(e.target.closest('a'))s.root.close()}
  })
}
export function openDesignEvidence(project,jobId,navigate){
  const s=modal('专精委托 · 冻结取材')
  void s.run(async()=>{
    const params=new URLSearchParams({projectId:project.id,evidence:jobId})
    const response=await fetch('/api/world-design?'+params,{cache:'no-store'})
    if(!response.ok)throw Error('当前无法读取这份委托的冻结取材。')
    const {packet,proposalId}=await response.json()
    const details=(title,body)=>'<details class="wp-more"><summary>'+esc(title)+'</summary>'+body+'</details>'
    const text=(title,value)=>value?'<h4>'+esc(title)+'</h4><p class="wp-body">'+esc(value)+'</p>':''
    const link=(kind,id,rows,label)=>rows?.some(r=>r.id===id)?'<button type="button" class="btn plain small" data-current-type="'+kind+'" data-id="'+esc(id)+'">'+esc(label)+'</button>':''
    const topic=packet.topic
    const fields={question:'问题',constraints:'约束',options:'备选',decisions:'决定',rejected:'否决',openQuestions:'待解决'}
    const facts={category:'分类',scope:'适用范围',time:'世界时间',knowledge:'知情范围',source:'原文依据',aliases:'别名'}
    s.show(text(packet.specialty,packet.assignment)+text('确认承接的讨论',packet.conversationNotes)+text('补充材料',packet.authorMaterial)+
      (topic?details('构思议题 · '+topic.title,Object.entries(fields).map(([key,title])=>text(title,topic[key])).join('')+link('world_topic',topic.id,project.topics,'查看现行议题')):'')+
      (packet.skills||[]).map(v=>details('专精 Skill · '+v.title+' · v'+v.version,text('当时使用的指引',v.instructions)+link('world_skill',v.id,project.designSkills,'查看现行 Skill'))).join('')+
      packet.entries.map(v=>details('世界条目 · '+v.title,text('当时的原文',v.body)+Object.entries(facts).map(([key,title])=>text(title,v[key])).join('')+link('world',v.id,project.entries,'查看现行条目'))).join('')+
      (proposalId?link('world_proposal',proposalId,project.proposals,'打开成果提案'):''))
    s.body.onclick=e=>{const b=e.target.closest('[data-current-type]');if(b){s.root.close();navigate(b.dataset.currentType,b.dataset.id)}}
  })
}
export function openWorldSnapshot(project,title,initialType='',initialId=''){
  const s=modal('留档只读 · '+title),sources=worldStudioSources(project)
  const link=(type,id,label)=>'<button type="button" class="btn plain small" data-snap-type="'+esc(type)+'" data-id="'+esc(id)+'">'+esc(label)+'</button>'
  let offset=0
  function selected(type,id){
    if(!id)return ''
    let heading='',body='',links=[]
    if(type==='node'||type==='edge'){
      const isNode=type==='node',g=project.canvas,r=(isNode?g.nodes:g.edges).find(x=>x.id===id)
      if(!r)return ''
      heading=r.title||r.label;body=[r.body,r.notes?.from,r.notes?.to].filter(Boolean).join('\n')
      if(isNode){
        if(r.source)links.push(link(r.source.type,r.source.id,'查看这一版的来源记录'))
        if(r.parentId)links.push(link('node',r.parentId,'所属分支 · '+(g.nodes.find(n=>n.id===r.parentId)?.title||r.parentId)))
        if(r.spaceId)links.push(link('edge',r.spaceId,'所属关联画布'))
        links.push(...g.edges.filter(e=>e.from===id||e.to===id).map(e=>link('edge',e.id,'连线 · '+e.label)))
      }else{
        links=[r.from,r.to].map(nid=>link('node',nid,'端点 · '+(g.nodes.find(n=>n.id===nid)?.title||nid)))
        for(const rel of project.relationProposals||[]){
          const edge=worldRelationEdge(project,rel)
          if(edge.id===id)links.push(link('relation',rel.id,(edge.state==='changed'?'历史引文（连线已改） · ':edge.state==='unverified'?'原引文（分支待核对） · ':'依据 · ')+rel.relation.label))
        }
      }
    }else if(type==='relation'){
      const row=project.relationProposals?.find(r=>r.id===id)
      if(!row)return ''
      const r=row.relation;heading=r.label;body=r.quote
      const state=worldRelationEdge(project,row).state
      if(state==='changed'||state==='removed')body+=(state==='changed'?'\n留档中的连线已改动。':'\n留档中的原连线已移除。')+'以上是采纳时的历史引文。'
      if(state==='unverified')body+='\n早期留档未记录采纳时的具体卡片，请核对分支。'
      links=[link('world',r.source,'查看留档中的依据条目'),...['from','to'].map(k=>link('world',r[k],'端点 · '+(project.entries.find(e=>e.id===r[k])?.title||r[k])))]
    }else{
      const record=type==='world'?project.entries.find(e=>e.id===id):sources.find(e=>e.type===type&&e.id===id)
      if(!record)return ''
      heading=record.title;body=record.body
      const locations=worldLocations(project,type,id)
      links=[...locations.cards.map(c=>link('node',c.id,'卡片 · '+c.path)),...locations.edges.map(e=>link('edge',e.id,'连线 · '+e.title)),...locations.relations.map(r=>link('relation',r.id,'关系 · '+r.title))]
    }
    return '<h3>'+esc(heading)+'</h3><p class="wp-body">'+esc(body)+'</p><div class="wp-actions">'+links.join('')+'</div>'
  }
  s.show('<label class="wp-field">查这份留档<input name="snapshotQuery" type="search" maxlength="240"></label><div data-snap-list></div><article data-snap-item tabindex="-1"></article>')
  const list=s.body.querySelector('[data-snap-list]'),article=s.body.querySelector('[data-snap-item]')
  function listPage(){
    const query=s.value('snapshotQuery')
    if(!query.trim()){list.textContent='';return}
    const page=searchWorldProject(project,[],query,{offset})
    list.innerHTML='<p>'+page.total+' 项匹配</p>'+page.items.map(r=>link(r.type,r.id,r.kind+' · '+r.title)).join('')+
      (offset?btn('prior','上一页','plain small'):'')+(page.nextOffset!=null?btn('next','下一页','plain small'):'')
  }
  article.innerHTML=selected(initialType,initialId)
  s.body.oninput=()=>{offset=0;listPage()}
  s.body.onclick=event=>{
    const b=event.target.closest('button')
    if(b?.dataset.snapType){article.innerHTML=selected(b.dataset.snapType,b.dataset.id);article.focus();return}
    if(b?.dataset.wr==='next'||b?.dataset.wr==='prior'){offset+=b.dataset.wr==='next'?40:-40;listPage()}
  }
}
export function openWorldRelation(project,sourceId,after){
  const s=modal('据原文提出画布关系'),source=project.entries.find(e=>e.id===sourceId)
  const opts=project.entries.map(e=>[e.id,e.title])
  s.show('<p class="wp-caption">依据原文 · '+esc(source.title)+'</p><details><summary>展开原文</summary><p class="wp-body">'+esc(source.body)+'</p></details>'+
    select('from','关系起点',opts)+select('to','关系终点',opts)+input('label','两者的关系')+
    '<label class="wp-field">支持这条关系的连续原句<textarea name="quote" rows="3" maxlength="12000"></textarea></label><label class="wp-field" data-occurrence hidden>原句重复，请指定第几处<input type="number" name="occurrence" min="1" step="1"></label>'+btn('propose-relation','送交审核','primary'))
  s.body.querySelector('[name=from]').value=sourceId
  s.body.querySelector('[name=quote]').oninput=()=>{const q=s.value('quote');s.body.querySelector('[data-occurrence]').hidden=!q||source.body.indexOf(q)===source.body.lastIndexOf(q)}
  const other=opts.find(([id])=>id!==sourceId);if(other)s.body.querySelector('[name=to]').value=other[0]
  s.body.onclick=e=>{if(!e.target.closest('[data-wr=propose-relation]'))return;void s.run(async()=>{
    const quote=s.value('quote'),occurrence=s.value('occurrence')
    let start=source.body.indexOf(quote)
    if(start!==source.body.lastIndexOf(quote)){
      const n=Number(occurrence)
      if(!Number.isSafeInteger(n)||n<1)throw Error('原句在条目中重复，请填写要引用的出现次序。')
      for(let i=1;i<n&&start>=0;i++)start=source.body.indexOf(quote,start+1)
    }
    const response=await fetch('/api/world-projects',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({action:'proposeRelation',projectId:project.id,ifRevision:project.revision,relation:{source:sourceId,from:s.value('from'),to:s.value('to'),label:s.value('label'),quote,start}})})
    const result=await response.json();if(!response.ok)throw Error(result.message||'提案未提交。')
    s.show('<p>关系已送到本项目的「提案审核」。</p>');after?.()
  })}
}
export function relationEdgeId(project,row){
  return worldRelationEdge(project,row).id
}
export async function locateWorldEvidence(entry,ref){
  const body=entry.body,quote=ref.quote,at=body.indexOf(quote),same=ref.digest===await textDigest(body)
  const exact=Number.isSafeInteger(ref.start)&&ref.start>=0&&body.slice(ref.start,ref.start+quote.length)===quote
  const start=same&&exact?ref.start:at>=0&&at===body.lastIndexOf(quote)?at:-1
  const message=same&&start>=0?'已定位关系依据原句。':start>=0?'依据条目已改写，定位到当前唯一相同原句。':at<0?'依据条目已改写，保留采纳时的引文。':'当前条目有多处相同引文，请人工核对。'
  return {id:entry.id,body,quote,start,message}
}
export function worldRelationQueue(project){
  const rows=project.relationProposals||[]
  if(!rows.length)return ''
  const entries=new Map(project.entries.map(e=>[e.id,e.title]))
  const pathChoices=new Map()
  function endpointField(side,id){
    if(!pathChoices.has(id)){
      const srcs=new Set(project.canvas.nodes.filter(n=>n.source?.type==='world'&&n.source.id===id).map(n=>n.id))
      pathChoices.set(id,worldLocations(project,'world',id).cards.filter(n=>srcs.has(n.id)))
    }
    const matches=pathChoices.get(id),label=side==='from'?'起点分支':'终点分支'
    if(matches.length<2)return '<small>'+label+' · '+esc(matches[0]?.path||'主画布（将创建卡片）')+'</small>'
    return select(side,label,[['','请选择画布位置'],...matches.map(n=>[n.id,n.path+' · '+n.id])])
  }
  return '<section class="wp-page"><h2>画布关系提案</h2>'+[...rows].reverse().map(p=>{
    const r=p.relation,controls=p.status==='pending'?['approve','reject'].map((v,i)=>`<button class="btn ${i?'plain':'outline'} small" data-wp="${v}-relation" data-id="${esc(p.id)}">${i?'搁置':'采纳并连线'}</button>`).join(''):p.status==='approved'?'已采纳':'已搁置'
    const endpoint=(id)=>`<button class="btn plain small" type="button" data-wp="open-entry" data-id="${esc(id)}">${esc(entries.get(id))}</button>`
    const state=worldRelationEdge(project,p).state
    const paths=p.status==='pending'?'<div class="wp-form-grid">'+endpointField('from',r.from)+endpointField('to',r.to)+'</div>':
      state==='changed'?'<p class="wp-error">当前连线已经改动，下方引文仅对应原采纳关系。请重新核对。</p>':state==='removed'?'<p>原连线已移除。</p>':state==='unverified'?'<p>条目、方向和引文相符。早期记录未保存具体端点卡片，请核对分支。</p>':''
    return `<details class="wp-more" data-world-relation="${esc(p.id)}" ${p.status==='pending'?'open':''}><summary>${esc(entries.get(r.from))} · ${esc(r.label)} · ${esc(entries.get(r.to))}</summary>${paths}<blockquote>${esc(r.quote)}</blockquote><p>端点　${endpoint(r.from)} · ${endpoint(r.to)}</p><p>依据条目　${esc(entries.get(r.source))}</p><button class="btn plain small" data-wp="relation-original" data-id="${esc(p.id)}">查看依据原句</button>${relationEdgeId(project,p)?'<button class="btn plain small" data-wp="relation-edge" data-id="'+esc(p.id)+'">查看画布关系</button>':''}${controls}</details>`
  }).join('')+'</section>'
}
let located=''
const locating=new WeakMap()
export async function focusWorldCitation(book,chapter,textarea,notify){
  if(!textarea||!chapter)return
  const hash=location.hash,params=new URLSearchParams(hash.slice(1))
  if(!params.has('wrProject')||!params.has('wrEntry')||params.get('book')!==book.id||params.get('chapter')!==chapter.id||located===hash||locating.get(textarea)===hash)return
  locating.set(textarea,hash)
  try{
    const response=await fetch('/api/world-projects?id='+encodeURIComponent(params.get('wrProject')))
    if(location.hash!==hash||!textarea.isConnected)return
    if(!response.ok)throw Error('读取原句失败，可再次打开该引文重试。')
    const data=await response.json()
    if(location.hash!==hash||!textarea.isConnected)return
    const c=data.project?.entries.find(e=>e.id===params.get('wrEntry'))?.citation
    if(!c||chapter.id!==c.chapterId||book.id!==c.bookId){located=hash;throw Error('该章的世界书引文已失效。')}
    let start=c.start,end=c.end
    const body=chapter.manuscript??textarea.value,displayed=textarea.value
    if(editorText(body)!==displayed)return
    if(await textDigest(body)!==c.digest || body.slice(start,end)!==c.quote){
      if(location.hash!==hash||!textarea.isConnected)return
      start=body.indexOf(c.quote)
      if(start<0||body.indexOf(c.quote,start+1)>=0){located=hash;throw Error('章稿已改，原句无法唯一定位。已保留原版引文。')}
      end=start+c.quote.length
    }
    if(location.hash!==hash||!textarea.isConnected||textarea.value!==displayed)return
    textarea.focus();textarea.setSelectionRange(editorOffset(body,start),editorOffset(body,end));textarea.scrollIntoView({block:'center'});located=hash;notify?.('已定位世界书依据原句。')
  }catch(error){if(location.hash===hash&&textarea.isConnected)notify?.(error.message)}
  finally{if(locating.get(textarea)===hash)locating.delete(textarea)}
}
if(typeof window!=='undefined')window.addEventListener('hashchange',()=>{located=''})
