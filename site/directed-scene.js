import {actorInput} from './directing-profiles.js'
import {textDigest} from './manuscript.js'

const rules = {
  world: '从 sources 中选择与 publicScene 相符的 id，返回 JSON 对象。sourceIds 是字符串数组，允许为空。',
  director: '根据本次委托的目标和顺序，从 cast 中选择首位参与者。返回 JSON 对象，first 为该参与者名称。',
  actor: '为 speaker 填写本轮输入。可用信息为 publicSituation、profile 和 perceived。返回 JSON 对象，speech 是对外发言，attempt 是拟执行的动作，intent 是仅供记录的意图。三项都是字符串，允许留空。',
  judge: '将本轮尝试转换为已发生的事件。仅依据 publicScene、sources 和 occurred 选择 availableOutcomes 中的一个 id，或返回 null。返回 JSON 对象，outcome 为所选 id 或 null，speechHeard 为在场者是否听到 offeredSpeech，next 为 cast 中下一位参与者的名称，stop 为布尔值。',
  writer: '按 writingSkill 和 viewpoint 输出正文文本。事件依据为 events，背景依据为 publicScene，人物可用信息来自 profile。',
  critic: '核对 draft 与本次给出的来源、人物可见信息及事件记录。返回 JSON 对象，verdict 取 pass 或 revise。通过时 issues 为空数组，需要修订时 issues 为标明位置及差异的非空字符串数组。'
}

function check(ok,message){if(!ok)throw Error(message)}
function string(value,max=20000){return typeof value==='string'&&value.length<=max}
function ids(items){return items.map(item=>item.id)}
function validList(list,max=20000){return Array.isArray(list)&&list.length<=100&&list.every(item=>item&&typeof item.id==='string'&&/^[\w.-]{1,80}$/.test(item.id)&&string(item.text,max)&&item.text.trim())&&new Set(ids(list)).size===list.length}

export function validateDirectedRequest(config){
  const {packet,mode,worldSources,outcomes,maxTurns,maxCalls,stageTokens,maxOutputTokens}=config
  check(config.optIn===true,'请明确选择导演实验。')
  check(['original','independent'].includes(mode),'请明确选择写作模式。')
  check(config.conversationNotes===undefined||(mode==='original'&&config.notesConfirmed===true&&string(config.conversationNotes)),'协助笔记须由作者确认，独立写作仅能使用本次冻结材料。')
  check(packet&&['scene','publicScene','goal','viewpoint','writingSkill'].every(key=>string(packet[key],key==='writingSkill'?150000:20000)&&packet[key].trim()),'场景冻结材料不完整。')
  const cast=Object.keys(packet.actors||{})
  check(cast.length===2&&cast.includes(packet.viewpoint)&&cast.every(name=>string(name,100)&&name.trim()&&string(packet.actors[name].voice)&&string(packet.actors[name].intent)&&Array.isArray(packet.actors[name].knowledge)),'请冻结两个人物各自的语言、动机和认知。')
  check(validList(worldSources,150000)&&validList(outcomes),'请检查规则与可观察结果的编号和原文。')
  check(config.schemaVersion===undefined||config.schemaVersion===2,'不支持的导演场景包版本。')
  if(config.schemaVersion===2){
    check(outcomes.every(item=>(item.owner==='environment'||cast.includes(item.owner))&&Array.isArray(item.sourceIds)&&item.sourceIds.every(key=>ids(worldSources).includes(key))),'每种结果需标明能作出动作的人物或环境，以及依据的冻结条目。')
    check(config.turnOrder===undefined||(Array.isArray(config.turnOrder)&&config.turnOrder.length<=maxTurns&&config.turnOrder.every(actor=>cast.includes(actor))),'指定出场顺序超出角色或回合范围。')
  }
  const known=new Set(ids(outcomes))
  check(outcomes.every(item=>item.requires===undefined||(Array.isArray(item.requires)&&item.requires.every(key=>known.has(key)&&key!==item.id))),'结果的前置条件缺失。')
  check(Number.isInteger(maxTurns)&&maxTurns>=1&&maxTurns<=8,'导演场景支持一至八个回合。')
  const required=4+2*maxTurns
  check(Number.isInteger(stageTokens)&&stageTokens>=160&&stageTokens<=4000&&Number.isSafeInteger(maxCalls)&&maxCalls>=required&&maxCalls<=24&&Number.isSafeInteger(maxOutputTokens)&&maxOutputTokens>=required*stageTokens&&maxOutputTokens<=64000,'调用次数或输出预算不足以完成所选回合及独立审查。')
  return {cast,required}
}

function readJson(text,stage){
  try{return JSON.parse(text.trim().replace(/^\s*```(?:json)?\s*/i,'').replace(/\s*```\s*$/,''))}
  catch{throw Error(stage+' 的返回格式有误，已停止，请核对当次回执。')}
}

export async function runDirectedScene(config,call){
  const {cast}=validateDirectedRequest(config)
  const {packet,worldSources,outcomes,mode,stageTokens}=config
  const notes=mode==='original'&&config.conversationNotes?{confirmedAuthorNotes:config.conversationNotes}:{}
  const receipts=[],turns=[],events=[]
  async function step(stage,role,input,asJson=true){
    check(receipts.length<config.maxCalls&&(receipts.length+1)*stageTokens<=config.maxOutputTokens,'调用预算已用完。')
    const payload=JSON.stringify(input)
    const response=await call({stage,instructions:rules[role],input:payload,maxOutputTokens:stageTokens})
    check(string(response?.text,100000)&&response.text.trim(),'该阶段未收到有效回单。')
    const {model,usage,startedAt,completedAt,responseIdSha256,requestIdSha256}=response.receipt||{}
    receipts.push({stage,inputSha256:await textDigest(JSON.stringify({instructions:rules[role],payload})),outputSha256:await textDigest(response.text),model,usage,startedAt,completedAt,responseIdSha256,requestIdSha256})
    return asJson?readJson(response.text,stage):response.text.trim()
  }
  const selected=await step('world','world',{publicScene:packet.publicScene,sources:worldSources.map(({id,text})=>({id,text}))})
  check(Array.isArray(selected?.sourceIds)&&selected.sourceIds.every(id=>ids(worldSources).includes(id)),'世界顾问引用了冻结包以外的条目。')
  const sources=worldSources.filter(source=>selected.sourceIds.includes(source.id)).map(({id,text})=>({id,text}))
  const order=config.turnOrder||[]
  const direction=await step('director','director',{scene:packet.scene,goal:packet.goal,cast,publicScene:packet.publicScene,...(order.length?{authorTurnOrder:order}:{}),...notes})
  check(cast.includes(direction?.first),'导演选择了场外演员。')
  const firstSpeaker=order[0]||direction.first
  let speaker=firstSpeaker
  for(let i=0;i<config.maxTurns;i++){
    const intent=await step('actor-'+(i+1),'actor',actorInput(packet,speaker,events))
    check(intent&&['speech','attempt','intent'].every(key=>string(intent[key],3000)),'演员返回的意图、台词或动作字段有误。')
    const happened=new Set(events.map(event=>event.outcomeId))
    const choices=outcomes.filter(item=>{
      if(config.schemaVersion===2&&((item.owner!=='environment'&&item.owner!==speaker)||!item.sourceIds.every(id=>selected.sourceIds.includes(id))))return false
      return !happened.has(item.id)&&(item.requires||[]).every(id=>happened.has(id))
    }).map(({id,text})=>({id,text}))
    const decision=await step('judge-'+(i+1),'judge',{speaker,cast,publicScene:packet.publicScene,sources,occurred:events,offeredSpeech:intent.speech,attemptedAction:intent.attempt,availableOutcomes:choices})
    check(decision&&cast.includes(decision.next)&&typeof decision.stop==='boolean'&&typeof decision.speechHeard==='boolean'&&(decision.outcome===null||choices.some(choice=>choice.id===decision.outcome)),'裁决引用了未确认或尚不可能发生的外部结果。')
    const outcome=choices.find(choice=>choice.id===decision.outcome)
    const committed={speaker,speech:decision.speechHeard?intent.speech:'',action:outcome?.text||'',outcomeId:outcome?.id||null}
    const next=order[i+1]||decision.next
    const stop=decision.stop&&!order[i+1]
    turns.push({speaker,actorIntent:{speech:intent.speech,attempt:intent.attempt,intent:intent.intent},decision:{next,stop,speechHeard:decision.speechHeard,outcome:committed.outcomeId},committed})
    events.push(committed)
    if(stop)break
    speaker=next
  }
  const viewpoint=packet.viewpoint
  const draft=await step('compose','writer',{publicScene:packet.publicScene,viewpoint,profile:actorInput(packet,viewpoint,[]).profile,writingSkill:packet.writingSkill,events,...notes},false)
  const critique=await step('review','critic',{scene:packet.scene,goal:packet.goal,publicScene:packet.publicScene,viewpoint,castProfiles:Object.fromEntries(cast.map(actor=>[actor,actorInput(packet,actor,[]).profile])),sources,turns,draft})
  check(critique&&['pass','revise'].includes(critique.verdict)&&Array.isArray(critique.issues)&&critique.issues.every(item=>string(item,2000)&&item.trim())&&(critique.verdict==='revise'?critique.issues.length>0:critique.issues.length===0),'因果审查结论与问题清单不一致。')
  return {status:'awaiting_author_review',mode,sourceIds:ids(sources),firstSpeaker,turns,draft,critique,receipts,limits:{maxCalls:config.maxCalls,stageTokens,totalOutputCap:config.maxOutputTokens},calls:receipts.length}
}
