export function referenceMeta(raw) {
  if (!raw || typeof raw !== 'object') return null
  const keys = ['projectId','versionId','entryId','versionTitle','projectTitle','baseHash','grantId']
  if (!keys.slice(0,3).every(k=>typeof raw[k]==='string' && raw[k].length>0 && raw[k].length<=240)) return null
  return {...Object.fromEntries(keys.map(k=>[k,typeof raw[k]==='string'?raw[k].slice(0,300):''])),...(raw.follow===true?{follow:true}:{})}
}

export const referenceFields = ['title','body','category','aliases','rule','pattern','priority','enabled','referenceActivation']
export const worldVersionLabel = r => r?.worldReference
  ? r.worldReference.projectTitle+' · '+r.worldReference.versionTitle : ''

export function referenceRuleReason(raw,scene) {
  const rule=raw.referenceActivation
  if (!rule || rule.disable || rule.manualOnly) return ''
  if(rule.constant) return '所引世界的常驻设定'
  const text=[scene.region,scene.scene,scene.brief,scene.keywords].filter(Boolean).join('\n').normalize('NFKC').toLowerCase()
  const matches=terms=>(terms||[]).filter(t=>typeof t==='string'&&t.trim()&&text.includes(t.normalize('NFKC').toLowerCase()))
  const primary=matches(rule.key),secondary=matches(rule.keysecondary)
  if(!primary.length)return ''
  if(rule.selective && rule.keysecondary?.length){
    const all=secondary.length===rule.keysecondary.length, any=secondary.length>0
    if(![any,!all,!any,all][rule.selectiveLogic??0])return ''
  }
  return '所引世界关键词「'+primary[0]+'」'
}

export function safeReferenceActivation(input) {
  if(!input||typeof input!=='object')return null
  const words=k=>Array.isArray(input[k])?input[k].filter(s=>typeof s==='string'&&s.length<=1000).slice(0,1000):[]
  return {key:words('key'),keysecondary:words('keysecondary'),constant:input.constant===true,
    disable:input.disable===true,manualOnly:input.manualOnly===true,selective:input.selective!==false,
    selectiveLogic:[0,1,2,3].includes(input.selectiveLogic)?input.selectiveLogic:0}
}
