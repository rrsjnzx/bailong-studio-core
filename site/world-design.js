import { worldProjectTools } from './world-project-contract.js'

export const specialties = {
  concept: ['世界观构思', '在委托中说明希望系统提出哪些可选设定。'],
  gaps: ['设定完善与缺口检查', '指定要检查的条目，返回仍缺失或待确认的信息。'],
  inference: ['设定推演', '从选定条目中列出前提，说明因果关系，标注尚缺的依据。'],
  stress: ['设定压力测试', '提交待检验的规则和条件，查看适用结果。'],
  consistency: ['逻辑与一致性审查', '选择需要对照的条目，查看冲突及对应依据。'],
  research: ['专业知识研究', '指定问题和可用资料，记录引用及待查事项。'],
  impact: ['关系提取与修改影响分析', '提交条目关系或拟议变更，查看依据及受影响的条目。'],
  refactor: ['大型世界书整理与重构', '选择待整理的资料，返回目录或条目调整提案。']
}
export const topicFieldNames = {
  question:'设计问题', constraints:'作者约束', options:'候选方向', decisions:'已有决定',
  rejected:'否决方向', openQuestions:'未决问题'
}
const object = (properties, required=[]) => ({type:'object', properties, required, additionalProperties:false})
const id = {type:'string', maxLength:200}
const page = {type:'integer', minimum:0}
const read = {readOnlyHint:true, untrustedContentHint:true}
const fields = worldProjectTools.find(tool => tool.name === 'propose_world_entry').inputSchema.properties
export const worldDesignTools = [
  {name:'list_world_design_jobs', title:'查看作者开放的世界设计委托',
    description:'列出当前账号已确认且可提交的专精委托编号。多项时让作者指定。可按 projectId 过滤，按 nextOffset 翻页。',
    inputSchema:object({projectId:id,offset:page}), annotations:read},
  {name:'read_world_design_job', title:'读取世界设计委托的冻结资料',
    description:'从第 0 页起，带回上一页的 nextCursor 作为 cursor 读取 nextPage。将 text 依次拼接成 JSON，仅据作者确认的资料工作。末页返回提交所需的 readReceipt。',
    inputSchema:object({jobId:id,page,cursor:{type:'string',description:'从上一页返回的 nextCursor；可重读已获准页面。'}},['jobId']), annotations:read},
  {name:'submit_world_design_proposal', title:'将世界设计成果送交作者审核',
    description:'首次提交须附上末页的 readReceipt。reason 说明前提、引用的条目编号、变动影响及不确定性。修改须保留有效原文，且仅限本次已选条目。省略 targetId 为新建。过期请作者重新确认材料。',
    inputSchema:object({jobId:id,readReceipt:{type:'string',description:'读完全部冻结材料后取得的签收凭据。'},targetId:fields.targetId,entry:fields.entry,reason:fields.reason},['jobId','entry','reason']),
    annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true}}
]
const endpoint = '/api/world-design'
async function request(path, payload) {
  const response=await fetch(path,payload?{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)}:{cache:'no-store',credentials:'same-origin'})
  const data=await response.json().catch(()=>null)
  if(!response.ok || !data)throw new Error((typeof data?.error==='string'?data.error:data?.error?.message)||data?.message||'专精委托暂时无法读取，请重试。')
  return data
}
export const browserWorldDesignTools=worldDesignTools.map(tool=>({...tool,async execute(args={}) {
  const data=await request(endpoint,{action:'tool',name:tool.name,args})
  return {content:[{type:'text',text:JSON.stringify(data)}]}
}}))

const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c])
const options=(rows,value)=>rows.map(([k,v])=>'<option value="'+esc(k)+'" '+(value===k?'selected':'')+'>'+esc(v)+'</option>').join('')
const btn=(act,text,style='outline')=>'<button type="button" class="btn '+style+'" data-design-action="'+act+'">'+text+'</button>'
const drafts=new Map(),mounts=new WeakMap()
let visibleDesign=null
const fresh=()=>({accessRoute:'codex_web',mode:'independent',deviceId:'',workflow:'single',conversationNotes:'',specialty:'inference',assignment:'',material:'',topicId:'',topicFields:[],entryIds:[],skillIds:[],query:'',entryPage:0,preview:false,jobId:'',revision:''})
const stateFor=id=>{
  if(!drafts.has(id))drafts.set(id,{draft:fresh(),devices:[],jobs:[],next:null,listReady:false,message:'',error:'',busy:false})
  return drafts.get(id)
}
export function focusWorldDesignSkill(projectId,id){
  const state=stateFor(projectId)
  if(state.skillEdit?.skill.id===id)return true
  if(state.skillEdit?.dirty&&!confirm('前往所选 Skill 会结束当前编辑。放弃尚未保存的修改？'))return false
  state.skillEdit=null
  return true
}
export function hasWorldDesignDraft(projectId){
  const state=drafts.get(projectId)
  if(!state)return false
  const {draft:d}=state
  return Boolean(state.busy||state.skillEdit?.dirty||d.assignment.trim()||d.material.trim()||d.conversationNotes.trim()||d.topicId||d.entryIds.length||d.skillIds.length)
}
const entryNames={category:'类别',nature:'信息性质',scope:'适用范围',time:'世界时间',knowledge:'知情范围',source:'依据'}
const natureNames={fact:'客观事实',belief:'角色或群体认知',record:'历史记载',legend:'传说',hypothesis:'假设'}
function entryPreview(entry){
  const fields=Object.entries(entryNames).filter(([key])=>entry[key]).map(([key,label])=>'<div><dt>'+label+'</dt><dd>'+esc(key==='nature'?natureNames[entry[key]]||entry[key]:entry[key])+'</dd></div>').join('')
  return '<details class="wp-more"><summary>'+esc(entry.title)+'</summary><p class="wd-verbatim">'+esc(entry.body)+'</p><dl>'+fields+'</dl></details>'
}
const check=(name,id,title,checked)=>'<label><input type="checkbox" name="'+name+'" value="'+esc(id)+'" '+(checked?'checked':'')+'>'+esc(title)+'</label>'
const managementFields={source:'来源',license:'许可证',versionNotes:'版本说明',installNotes:'安装说明'}
function skillManager(p,s,positions){
  const d=s.skillEdit,rows=p.designSkills||[],summary='<summary>管理本世界的专精 Skill · '+rows.length+'</summary>'
  const edition=d?'<form data-design-skill><label class="wp-field">名称<input name="title" maxlength="200" required value="'+esc(d.skill.title)+'"></label>'+
    '<label class="wp-field">传给 AI 的有效指引<textarea name="instructions" maxlength="30000" rows="5" required>'+esc(d.skill.instructions)+'</textarea></label>'+
    '<label><input name="enabled" type="checkbox" '+(d.skill.enabled?'checked':'')+'>允许委托选用</label>'+
    '<details class="wp-more"><summary>来源、版本与许可说明</summary>'+Object.entries(managementFields).map(([key,label])=>'<label class="wp-field">'+label+'<textarea rows="2" maxlength="4000" name="'+key+'">'+esc(d.skill[key])+'</textarea></label>').join('')+'</details>'+
    '<div class="wp-actions"><button type="submit" class="btn primary">保存 Skill</button>'+btn('cancel-skill','取消编辑','plain')+'</div></form>':
    rows.map(r=>'<div data-skill-row="'+esc(r.id)+'"><div class="wp-actions"><span>'+esc(r.title)+' · v'+r.version+(r.enabled?'':' · 已停用')+'</span><button class="btn plain small" type="button" data-design-action="edit-skill" data-skill="'+esc(r.id)+'">编辑</button></div>'+(positions?positions(r.id):'')+'</div>').join('')+btn('new-skill','新增专精 Skill')
  return '<details class="wp-more" data-skill-manager '+(s.skillOpen||d?'open':'')+'>'+summary+edition+'</details>'
}
const usableSkills=p=>(p.designSkills||[]).filter(s=>s.enabled)
function materialList(project,d){
  const query=d.query.trim().toLocaleLowerCase(),chosen=new Set(d.entryIds)
  const eligible=project.entries.filter(e=>e.status==='confirmed'&&(!query||[e.title,e.category,e.id].some(s=>s?.toLocaleLowerCase().includes(query))))
  const size=60,total=Math.ceil(eligible.length/size),page=Math.min(d.entryPage,Math.max(0,total-1))
  const visible=eligible.slice(page*size,(page+1)*size)
  return '<div class="wp-checks">'+visible.map(e=>check('entryIds',e.id,e.title,chosen.has(e.id))).join('')+'</div>'+
    (total>1?'<div class="wp-actions">'+(page?btn('prev-entries','上一页','plain'):'')+' <span>'+String(page+1)+' / '+total+'</span> '+(page+1<total?btn('next-entries','下一页','plain'):'')+'</div>':!visible.length?'<p>没有符合条件的已确认条目。</p>':'')
}
function topicPicker(project,d){
  const topic=project.topics.find(t=>t.id===d.topicId)
  if(!topic)return ''
  const active=Object.entries(topicFieldNames).filter(([k])=>topic[k])
  return active.length?'<div class="wp-checks">'+active.map(([k,v])=>check('topicFields',k,v,d.topicFields.includes(k))).join('')+'</div>':'<small>此议题仅有标题。</small>'
}
const routeLabels={codex_web:'本地工具接口',subscription_agents:'配对设备 · 订阅额度'}
const modeLabels={independent:'独立创作',original:'对话协作'}
const workflowLabels={single:'单专家 · 1 次模型调用',panel:'专家会审 · 最多 3 次模型调用'}
const deviceOptions=(devices,selected)=>options([['','请选择已配对的设备'],...devices.map(h=>[h.id,h.label])],selected)
function routeFields(d,devices){
  const field=(key,label,values)=>'<label class="wp-field"><span>'+label+'</span><select name="'+key+'">'+options(Object.entries(values),d[key])+'</select></label>'
  return '<div class="wd-route">'+field('accessRoute','AI 接入方式',devices.length?routeLabels:{codex_web:routeLabels.codex_web})+field('mode','创作方式',modeLabels)+
    (d.mode==='original'?'<label class="wp-field"><span>确认承接的讨论要点</span><textarea name="conversationNotes" rows="3" maxlength="12000" placeholder="仅所填要点随冻结材料发出。">'+esc(d.conversationNotes)+'</textarea></label>':'')+
    (d.accessRoute==='subscription_agents'?'<label class="wp-field"><span>执行设备</span><select name="deviceId">'+deviceOptions(devices,d.deviceId)+'</select><small>在「AI 接入」配对或更新本机执行端。</small></label>'+field('workflow','执行分工',workflowLabels)+(d.workflow==='panel'?'<small>设定专家与反例核验员分别阅读冻结资料，统稿人核对两份意见后送交一项候选。</small>':''):'')+'</div>'
}
function form(project,d,devices){
  const entries=project.entries.filter(e=>e.status==='confirmed'),selected=new Set(entries.map(e=>e.id))
  const skills=usableSkills(project),missing=d.entryIds.some(id=>!selected.has(id))||(d.topicId&&!project.topics.some(t=>t.id===d.topicId))||d.skillIds.some(id=>!skills.some(s=>s.id===id))
  return '<form data-design-form><label class="wp-field"><span>专精方向</span><select name="specialty">'+options(Object.entries(specialties).map(([k,[name]])=>[k,name]),d.specialty)+'</select><small data-specialty-note>'+esc(specialties[d.specialty][1])+'</small></label>'+
    (skills.length?'<details class="wp-more"><summary>本次追加的专精 Skill · <span data-selected-skills>'+d.skillIds.length+'</span></summary><div class="wp-checks">'+skills.map(s=>check('skillIds',s.id,s.title+' · v'+s.version,d.skillIds.includes(s.id))).join('')+'</div></details>':'')+
    routeFields(d,devices)+'<label class="wp-field"><span>想解决什么问题？</span><textarea name="assignment" rows="3" required maxlength="12000" placeholder="说明希望解决的设定问题，以及需要核对的条件">'+esc(d.assignment)+'</textarea></label>'+
    '<label class="wp-field"><span>关联构思议题</span><select name="topicId">'+options([['','独立提问'],...project.topics.map(t=>[t.id,t.title])],d.topicId)+'</select></label><div data-topic-fields>'+topicPicker(project,d)+'</div>'+
    '<details class="wp-more"><summary>选择参考条目 · <span data-selected>'+d.entryIds.length+'</span></summary><label class="wp-field"><span>筛选已确认条目</span><input type="search" name="query" value="'+esc(d.query)+'" placeholder="按标题或类别查找"></label><div data-entry-list>'+materialList(project,d)+'</div></details>'+
    '<label class="wp-field"><span>本次补充材料（选填）</span><textarea name="material" rows="2" maxlength="40000" placeholder="可填写范围、已查证的参考资料或希望保留的悬念。">'+esc(d.material)+'</textarea></label>'+
    (missing?'<p role="alert">原先选择的资料已经移除或变更状态。'+btn('prune','移除失效选择','plain')+'</p>':'')+
    '<div class="wp-actions"><button type="submit" class="btn primary">核对取材</button><span data-clear-draft '+(hasWorldDesignDraft(project.id)?'':'hidden')+'>'+btn('clear','放弃草稿','plain')+'</span></div></form>'
}
function preview(project,d,devices){
  const topic=project.topics.find(t=>t.id===d.topicId),byId=new Map(project.entries.map(e=>[e.id,e]))
  return '<section><h3>确认本次委托</h3><p>'+esc(specialties[d.specialty][0])+' · '+d.entryIds.length+' 个条目</p>'+
    '<p>'+esc(routeLabels[d.accessRoute])+' · '+esc(modeLabels[d.mode])+(d.accessRoute==='subscription_agents'?' · '+esc(devices.find(v=>v.id===d.deviceId)?.label||d.deviceId)+' · '+esc(workflowLabels[d.workflow]):'')+'</p>'+
    (d.mode==='original'&&d.conversationNotes?'<h4>确认承接的讨论要点</h4><p class="wd-verbatim">'+esc(d.conversationNotes)+'</p>':'')+
    '<p class="wd-verbatim">'+esc(d.assignment)+'</p>'+
    (topic?'<h4>'+esc(topic.title)+'</h4>'+d.topicFields.map(f=>'<p class="wd-verbatim"><strong>'+esc(topicFieldNames[f])+'</strong>　'+esc(topic[f])+'</p>').join(''):'')+
    d.skillIds.map(id=>project.designSkills?.find(s=>s.id===id)).filter(Boolean).map(s=>'<details class="wp-more" data-frozen-skill><summary>'+esc(s.title)+' · v'+s.version+'</summary><p class="wd-verbatim">'+esc(s.instructions)+'</p></details>').join('')+
    d.entryIds.map(id=>byId.get(id)).filter(Boolean).map(entryPreview).join('')+
    (d.material?'<h4>补充材料</h4><p class="wd-verbatim">'+esc(d.material)+'</p>':'')+
    '<p>'+ (d.accessRoute==='subscription_agents'?'确认后，指定设备可按上述调用次数使用订阅额度，成果回到「提案审核」。':'确认后，委托将开放给本地工具接口。通过接口提交的提案进入「提案审核」。')+'</p><div class="wp-actions">'+btn('edit','返回编辑')+btn('issue','确认并开放委托','primary')+'</div></section>'
}
const statuses={open:'可领取',stale:'资料已更新，需重新委托',submitted:'已送审',cancelled:'已取消'}
const phases={ready:'等候指定设备',leased:'正在读取资料',running:'模型执行中',uncertain:'执行结果待核对'}
function jobStatus(j){
  if(j.status!=='open'||j.accessRoute!=='subscription_agents')return statuses[j.status]||j.status
  return j.phase==='running'&&j.leaseUntil<=Date.now()?'执行回执过期':phases[j.phase]||j.phase
}
function controls(j){
  if(j.accessRoute!=='subscription_agents')return j.status==='open'?'<p>委托已开放，可通过本地工具接口读取。</p>':''
  const button=(action,title)=>'<button class="btn plain" type="button" data-design-action="'+action+'" data-design-job="'+esc(j.jobId)+'">'+title+'</button>'
  let receipt
  try{receipt=JSON.parse(j.runReceipt||'{}')}catch{receipt={}}
  return '<p>'+esc(workflowLabels[j.workflow]||workflowLabels.single)+' · '+esc(modeLabels[j.mode])+'</p>'+
    (j.runError?'<p>'+esc(j.runError)+'</p>':'')+
    (receipt.model?'<p>执行模型 '+esc(receipt.model)+(receipt.outputSha256?' · 成果摘要 <code>'+esc(receipt.outputSha256.slice(0,16))+'</code>':'')+'</p>':'')+
    (receipt.agents?.length?'<ul>'+receipt.agents.map(a=>'<li>'+esc(({design:'设定推演',stress:'独立核验',editor:'统稿'})[a.role])+' · '+esc(a.model)+' · <code>'+esc(a.receipt.outputSha256.slice(0,16))+'</code></li>').join('')+'</ul>':'')+
    (j.status==='open'?'<div class="wp-actions">'+(j.phase==='uncertain'||j.phase==='running'&&j.leaseUntil<=Date.now()?button('retryDevice','核对后重试'):'')+button('cancelDevice','取消委托')+'</div>':'')
}
function jobList(s){
  return '<div class="wp-heading"><h3>已发委托</h3>'+btn('reload','刷新','plain')+'</div>'+
    (s.jobs.length?s.jobs.map(j=>'<details class="wp-more"><summary>'+esc(j.title)+' · '+esc(jobStatus(j))+'</summary><p>'+esc(specialties[j.specialty]?.[0])+' · '+esc(new Date(j.createdAt).toLocaleString('zh-CN'))+'</p><p>委托编号 <code>'+esc(j.jobId)+'</code></p>'+
    controls(j)+'<div class="wp-actions"><button type="button" class="btn plain small" data-wp="design-evidence" data-id="'+esc(j.jobId)+'">查看当时提交的取材</button>'+
    (j.proposalId?'<button type="button" class="btn plain small" data-wp="open-proposal" data-id="'+esc(j.proposalId)+'">打开成果提案</button>':'')+'</div></details>').join(''):'<p>'+(s.listReady?'目前没有已发委托。':'正在读取委托。')+'</p>')+
    (s.next!==null?btn('more','更多委托','plain'):'')
}
export function mountWorldDesign(host,project,saveSkill,positions,focusSkill){
  if(!host||!project?.id)return
  mounts.get(host)?.abort()
  const controller=new AbortController()
  mounts.set(host,controller)
  const s=stateFor(project.id)
  if(focusSkill){s.skillOpen=true;if(!s.skillEdit?.dirty)s.skillEdit=null}
  const attached=()=>host.isConnected&&!controller.signal.aborted
  const d=()=>s.draft
  if(d().revision&&d().revision!==project.revision){
    d().preview=false;d().jobId='';d().revision=''
    s.message='项目已经更新，请重新核对本次选择。'
  }
  const paint=()=>{
    if(!attached())return
    host.innerHTML='<section class="wp-page"><div class="wp-heading"><h2>世界设计委托</h2></div>'+
      '<fieldset class="wd-fields" '+(s.busy?'disabled':'')+'>'+(d().preview?preview(project,d(),s.devices):form(project,d(),s.devices))+(saveSkill&&(!d().preview||focusSkill)?skillManager(project,s,positions):'')+'</fieldset>'+
      '<p role="status" aria-live="polite" data-design-status></p><div data-design-jobs>'+jobList(s)+'</div></section>'
    host.querySelector('[data-design-status]').textContent=s.error||s.message
  }
  const refresh=async(more=false)=>{
    const serial=Symbol();s.read=serial
    try{
      const params=new URLSearchParams({projectId:project.id,offset:String(more?s.next:0)})
      const data=await request(endpoint+'?'+params)
      if(s.read!==serial)return
      s.jobs=more?[...new Map([...s.jobs,...data.jobs].map(j=>[j.jobId,j])).values()]:data.jobs
      if(Array.isArray(data.devices)){
        s.devices=data.devices
        const select=attached()&&host.querySelector('select[name=deviceId]')
        if(select)select.innerHTML=deviceOptions(s.devices,d().deviceId)
      }
      s.next=data.nextOffset;s.listReady=true
      if(attached())host.querySelector('[data-design-jobs]').innerHTML=jobList(s)
    }catch(error){
      if(attached()&&s.read===serial){
        host.querySelector('[data-design-status]').textContent=error.message
        if(!s.listReady)host.querySelector('[data-design-jobs]').innerHTML=btn('reload','重新读取已发委托')
      }
    }
  }
  const setChoice=(field,id,ticked)=>{
    d()[field]=ticked?[...new Set([...d()[field],id])]:d()[field].filter(x=>x!==id)
  }
  const showClear=()=>{
    const el=host.querySelector('[data-clear-draft]')
    if(el)el.hidden=!hasWorldDesignDraft(project.id)
  }
  const validate=()=>{
    if(!d().assignment.trim())throw new Error('请写下想解决的设计问题。')
    if(d().accessRoute==='subscription_agents'&&!s.devices.some(h=>h.id===d().deviceId))throw new Error('请选择有效的配对设备。')
    if(d().skillIds.some(id=>!usableSkills(project).some(s=>s.id===id)))throw new Error('先移除已经失效的专精 Skill。')
    const eligible=new Set(project.entries.filter(e=>e.status==='confirmed').map(e=>e.id))
    if(d().entryIds.some(id=>!eligible.has(id))||d().topicId&&!project.topics.some(t=>t.id===d().topicId))throw new Error('请先处理原先选择但已失效的资料。')
  }
  host.addEventListener('input',e=>{
    const input=e.target,n=input.name
    if(s.skillEdit&&input.closest('[data-design-skill]')){s.skillEdit.skill[n]=n==='enabled'?input.checked:input.value;s.skillEdit.dirty=true;return}
    if(['assignment','material','query','conversationNotes'].includes(n)){
      d()[n]=input.value
      if(n==='query'){d().entryPage=0;host.querySelector('[data-entry-list]').innerHTML=materialList(project,d())}
      showClear()
    }
  },{signal:controller.signal})
  host.addEventListener('change',e=>{
    const input=e.target,n=input.name
    if(['accessRoute','mode','workflow','deviceId'].includes(n)){
      d()[n]=input.value
      if(n==='mode'&&input.value==='independent')d().conversationNotes=''
      if(n==='accessRoute'&&input.value==='codex_web'){d().workflow='single';d().deviceId=''}
      paint();return
    }
    if(n==='entryIds'||n==='topicFields'||n==='skillIds'){
      setChoice(n,input.value,input.checked)
      if(n==='entryIds')host.querySelector('[data-selected]').textContent=d().entryIds.length
      if(n==='skillIds')host.querySelector('[data-selected-skills]').textContent=d().skillIds.length
    }
    if(n==='topicId'){d().topicId=input.value;d().topicFields=[];host.querySelector('[data-topic-fields]').innerHTML=topicPicker(project,d())}
    if(n==='specialty'){d().specialty=input.value;host.querySelector('[data-specialty-note]').textContent=specialties[input.value][1]}
    showClear()
  },{signal:controller.signal})
  host.addEventListener('submit',e=>{
    if(s.skillEdit&&e.target.matches('[data-design-skill]')){
      e.preventDefault()
      const editor=s.skillEdit
      if(!editor||s.busy)return
      if(editor.revision!==project.revision){s.error='项目版本已变，草稿已保留。请核对最新 Skill 后重新编辑。';paint();return}
      void saveSkill(editor.skill,editor.revision,()=>{s.skillEdit=null;s.skillOpen=true;s.error='';s.message='专精 Skill 已保存。'})
      return
    }
    if(!e.target.matches('[data-design-form]'))return
    e.preventDefault()
    try{validate();d().preview=true;d().revision=project.revision;d().jobId=crypto.randomUUID();s.error='';s.message=''}
    catch(error){s.error=error.message}
    paint()
  },{signal:controller.signal})
  host.addEventListener('click',async e=>{
    const action=e.target.closest('[data-design-action]')?.dataset.designAction
    if(!action||s.busy)return
    if(['new-skill','edit-skill','cancel-skill'].includes(action)){
      if(s.skillEdit?.dirty&&!confirm('放弃尚未保存的 Skill 修改？'))return
      s.skillOpen=true;s.error=''
      const id=e.target.closest('[data-skill]')?.dataset.skill
      s.skillEdit=action==='cancel-skill'?null:{skill:{...(project.designSkills?.find(r=>r.id===id)||{id:crypto.randomUUID(),title:'',instructions:'',enabled:true})},revision:project.revision,dirty:false}
      paint();return
    }
    if(['cancelDevice','retryDevice'].includes(action)){
      const jobId=e.target.closest('[data-design-job]')?.dataset.designJob
      if(!jobId||!window.confirm(action==='retryDevice'?'已核对设备日志和订阅用量？重新运行可能再次消耗额度。':'取消后设备无法交回本委托；已经开始的模型调用可能产生用量。'))return
      s.busy=true;s.error='';paint()
      try{await request(endpoint,{action,projectId:project.id,jobId,...(action==='retryDevice'?{confirmRisk:true}:{})});await refresh()}
      catch(error){s.error=error.message}
      finally{s.busy=false;paint()}
      return
    }
    if(action==='reload'||action==='more'){await refresh(action==='more');return}
    if(action==='prev-entries'||action==='next-entries'){
      d().entryPage=Math.max(0,d().entryPage+(action==='prev-entries'?-1:1))
      host.querySelector('[data-entry-list]').innerHTML=materialList(project,d());return
    }
    if(action==='clear'){
      if(window.confirm('放弃尚未开放的委托草稿？')){s.draft=fresh();s.error='';s.message='';paint()}
      return
    }
    if(action==='edit'){d().preview=false;s.error='';paint();return}
    if(action==='prune'){
      const ids=new Set(project.entries.filter(e=>e.status==='confirmed').map(e=>e.id))
      d().entryIds=d().entryIds.filter(id=>ids.has(id))
      d().skillIds=d().skillIds.filter(id=>usableSkills(project).some(s=>s.id===id))
      if(!project.topics.some(t=>t.id===d().topicId)){d().topicId='';d().topicFields=[]}
      s.error='';paint();return
    }
    if(action!=='issue'||!d().preview)return
    s.busy=true;s.error='';s.message='正在冻结所选资料…';paint()
    try{
      const {jobId,specialty,assignment,material,topicId,topicFields,entryIds,skillIds,revision,accessRoute,mode,deviceId,workflow,conversationNotes}=d()
      await request(endpoint,{action:'issue',projectId:project.id,ifRevision:revision,jobId,specialty,assignment,material,topicId,topicFields,entryIds,skillIds,accessRoute,mode,deviceId,workflow,conversationNotes})
      s.draft=fresh();s.message='委托已开放，可在已发委托中查看编号。'
      if(visibleDesign?.id===project.id&&visibleDesign.attached())await visibleDesign.refresh()
    }catch(error){s.error=error.message;s.message=''}
    finally{s.busy=false;if(visibleDesign?.id===project.id)visibleDesign.paint()}
  },{signal:controller.signal})
  visibleDesign={id:project.id,attached,paint,refresh}
  paint();void refresh()
}
