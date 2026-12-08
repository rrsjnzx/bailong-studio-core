import {relationNodes} from './world-relations.js'

const esc = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const views = new Map()
const states = {pending:'待确认',accepted:'已入图',rejected:'已驳回'}
const pageSize=10
function viewOf(book) {
  if (!views.has(book.id)) views.set(book.id,{open:false,taskId:'',status:'pending',page:0})
  return views.get(book.id)
}
export function selectWorldProposal(book,taskId,proposalId) {
  const task=book.worldRelations?.requests.find(t=>t.id===taskId)
  const index=task?.proposals.findIndex(p=>p.id===proposalId)??-1
  if(index<0)return false
  Object.assign(viewOf(book),{open:true,taskId,status:'all',query:'',page:Math.floor(index/pageSize),focusId:proposalId})
  return true
}
export function worldRelationsPanel(book) {
  const tasks=book.worldRelations?.requests || []
  const count=tasks.reduce((n,t)=>n+t.proposals.filter(p=>p.status==='pending').length,0)
  return '<details class="center-book world-source relation-panel" data-world-relations="'+esc(book.id)+'" '+(viewOf(book).open?'open':'')+'>'+
    '<summary>世界书关系提案'+(count?' <small class="chip">'+count+' 项待确认</small>':'')+'</summary>'+
    '<div class="world-source-inner" data-relation-body></div></details>'
}

export function mountWorldRelations(root,book,{flush,changed,notify,openSource,openEdge}) {
  if (!root || !book) return
  const main=root.closest('main'), body=root.querySelector('[data-relation-body]'),view=viewOf(book)
  const tasks=[...(book.worldRelations?.requests || [])].reverse()
  let busy=false
  const picked=()=>tasks.find(t=>t.id===view.taskId) || tasks.find(t=>t.proposals.some(p=>p.status==='pending')) || tasks[0]
  const button=(name,label,style='outline')=>'<button type="button" class="btn '+style+' small" data-rel="'+name+'">'+label+'</button>'
  function endpoints(row,side) {
    const matches=relationNodes(book,row[side])
    if(matches.length<=1)return ''
    return '<label class="field">'+esc(row[side])+'的画布卡片<select data-endpoint="'+side+'"><option value="">选择同名卡片</option>'+
      matches.map(n=>'<option value="'+esc(n.id)+'">'+esc(n.kind+' · '+(n.body?.slice(0,26) || n.id))+'</option>').join('')+
      '<option value="new">新建独立卡片</option></select></label>'
  }
  function draw() {
    const task=picked()
    if(!task){
      body.innerHTML='<p>在本书条目或导入原文中选「从原文提议关系」，即可交给已连接的 ChatGPT 或 Codex 分析。</p>'
      return
    }
    view.taskId=task.id
    const needle=(view.query||'').trim().toLocaleLowerCase()
    const rows=task.proposals.filter(row=>(view.status==='all'||row.status===view.status)&&
      (!needle||[row.from,row.to,row.label,row.reason,row.quote,row.id,row.edgeId].some(v=>v?.toLocaleLowerCase().includes(needle))))
    const pages=Math.max(1,Math.ceil(rows.length/pageSize))
    view.page=Math.max(0,Math.min(view.page,pages-1))
    const list=rows.slice(view.page*pageSize,(view.page+1)*pageSize).map(row=>{
      const basis=row.basis==='stated'?'原文明示':'AI 推测'
      const lost=row.status==='accepted'&&!book.canvas?.edges.some(edge=>edge.id===row.edgeId)
      const decisions=row.status==='pending'?'<div class="left-actions">'+button('accept','确认入图','primary')+button('reject','驳回')+'</div>':''
      return '<article class="relation-proposal record" tabindex="-1" data-proposal="'+esc(row.id)+'"><div class="record-main">'+
        '<div class="record-title"><h3>'+esc(row.from)+' <span class="relation-verb">'+esc(row.label)+'</span> '+esc(row.to)+'</h3>'+
        '<span class="chip '+(row.basis==='stated'?'match':'aside')+'">'+basis+'</span><small>'+esc(lost?'原关系已从画布移除':states[row.status])+'</small></div>'+
        '<p>'+esc(row.reason)+'</p><blockquote>'+esc(row.quote)+'</blockquote>'+
        '<div class="left-actions"><small>原文第 '+(row.start+1)+'–'+row.end+' 字符</small>'+button('evidence','对照原文','plain')+
        (row.status==='accepted'&&!lost&&openEdge?button('edge','在画布定位关系','plain'):'')+'</div>'+
        (row.status==='pending'?endpoints(row,'from')+endpoints(row,'to'):'')+decisions+'</div></article>'
    }).join('')
    const label=t=>t.title+(t.complete?'':' · 待 AI 分析')
    body.innerHTML='<div class="left-actions"><label class="field">分析原文<select data-rel-task>'+tasks.map(t=>'<option value="'+esc(t.id)+'" '+(t.id===task.id?'selected':'')+'>'+esc(label(t))+'</option>').join('')+'</select></label>'+
      '<label class="field">提案状态<select data-rel-status>'+Object.entries({...states,all:'全部'}).map(([value,title])=>'<option value="'+value+'" '+(value===view.status?'selected':'')+'>'+title+'</option>').join('')+'</select></label>'+
      '<label class="field">搜索本份原文的提案<input type="search" data-rel-query value="'+esc(view.query)+'" placeholder="对象、关系或引文"></label></div>'+
      (!task.complete?'<p>请在已连接的 ChatGPT 或 Codex 对话中说「处理《'+esc(book.project.title)+'》的世界书关系分析」。对话可直接读取原文并把提案送到这里。</p>':'')+
      list+(!list?'<p class="stage-help">'+(!task.complete?'正在等候关系提案。':!task.proposals.length?'分析已完成，未提出有原文依据的关系。':'没有符合当前筛选的提案。')+'</p>':'')+
      (pages>1?'<div class="left-actions">'+(view.page?button('prev','上一页'):'')+' <small>'+(view.page+1)+' / '+pages+'</small> '+(view.page+1<pages?button('next','下一页'):'')+'</div>':'')
  }
  async function post(input,buttonElement) {
    if (busy) return
    busy=true
    if (buttonElement) buttonElement.disabled=true
    try {
      await flush()
      const activeMain=document.querySelector('main [data-world-relations]')
      if(!activeMain || activeMain.dataset.worldRelations!==book.id) return
      const response=await fetch('/api/worldbook?'+new URLSearchParams({book:book.id,op:'relations'}),{
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input),signal:AbortSignal.timeout(45000),
      })
      if(response.redirected || response.status===401) throw Error('请登录书屋后重试。')
      const result=await response.json()
      if(!response.ok) throw Error(result.message || '关系操作未保存，请重试。')
      if(input.action==='check-source'){
        if(document.querySelector('main [data-world-relations]')?.dataset.worldRelations!==book.id)return
        const task=tasks.find(item=>item.id===input.taskId)
        const row=task?.proposals.find(item=>item.id===input.proposalId)
        if(row)await openSource({...task.source,start:row.start,end:row.end})
        return
      }
      view.taskId=result.taskId;view.open=true;view.page=0
      if(input.action==='start') view.status='pending'
      activeMain.open=true;activeMain.scrollIntoView({block:'nearest'})
      notify(input.action==='start'?'已登记原文，可在已连接的对话中发起分析。':result.status==='accepted'?'关系已加入本书画布。':'已驳回这条提案。')
      changed()
    } catch(error) {notify(error.message)}
    finally {busy=false;if(buttonElement?.isConnected)buttonElement.disabled=false}
  }
  root.addEventListener('toggle',()=>{view.open=root.open})
  main.addEventListener('click',event=>{
    const entry=event.target.closest('button[data-relation-request]')
    if(entry) {void post({action:'start',source:{type:entry.dataset.relationRequest,id:entry.dataset.sourceId}},entry);return}
    const buttonElement=event.target.closest('[data-rel]')
    if(!buttonElement || !root.contains(buttonElement))return
    const action=buttonElement.dataset.rel,task=picked()
    if(action==='prev'||action==='next'){view.page+=action==='next'?1:-1;draw();return}
    const article=buttonElement.closest('[data-proposal]')
    const row=task?.proposals.find(item=>item.id===article?.dataset.proposal)
    if(!row)return
    if(action==='edge'){if(row.status==='accepted'&&row.edgeId)openEdge?.(row.edgeId);return}
    if(action==='evidence') {void post({action:'check-source',taskId:task.id,proposalId:row.id},buttonElement);return}
    const choices=Object.fromEntries([...article.querySelectorAll('[data-endpoint]')].map(s=>[s.dataset.endpoint,s.value]))
    if(action==='accept'&&Object.values(choices).some(v=>!v)){notify('请选择同名卡片的对应端点。');return}
    void post({action:'decide',taskId:task.id,proposalId:row.id,decision:action==='accept'?'accepted':'rejected',choices},buttonElement)
  })
  body.addEventListener('input',event=>{
    if(!event.target.matches('[data-rel-query]'))return
    view.query=event.target.value;view.page=0
    if(event.isComposing)return
    draw();body.querySelector('[data-rel-query]')?.focus()
  })
  body.addEventListener('compositionend',event=>{
    if(event.target.matches('[data-rel-query]')){view.query=event.target.value;draw();body.querySelector('[data-rel-query]')?.focus()}
  })
  body.addEventListener('change',event=>{
    if(event.target.matches('[data-rel-task]'))view.taskId=event.target.value
    else if(event.target.matches('[data-rel-status]'))view.status=event.target.value
    else return
    view.page=0;draw()
  })
  draw()
  if(view.focusId){
    const id=view.focusId;view.focusId=''
    requestAnimationFrame(()=>{
      const item=[...body.querySelectorAll('[data-proposal]')].find(el=>el.dataset.proposal===id)
      item?.focus({preventScroll:true});item?.scrollIntoView({block:'center'})
    })
  }
}
