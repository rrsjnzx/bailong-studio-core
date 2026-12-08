import {LibraryError} from './cloud-store.mjs'
const hex=/^[a-f0-9]{64}$/
const kinds=['catalog','canon']
const hash=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('')
export const worldArchiveKey=(user,digest,kind)=>'world-originals/'+encodeURIComponent(user)+'/'+encodeURIComponent(digest)+'/'+kind
const fail=(text,status=400)=>{throw new LibraryError(text,status)}
function archives(backup){return new Map(backup.documents.flatMap(d=>d.document?.sourceArchive?[[d.document.sourceArchive.digest,d.document.sourceArchive]]:[]))}
function encode(bytes){
  const chunks=[]
  for(let i=0;i<bytes.length;i+=24576)chunks.push(btoa(String.fromCharCode(...bytes.subarray(i,i+24576))))
  return chunks.join('')
}
async function verifyDesc(desc){
  if(!hex.test(desc.digest)||kinds.some(k=>!hex.test(desc.files?.[k]?.sha256??'')||!Number.isSafeInteger(desc.files[k].bytes)||desc.files[k].bytes<0||desc.files[k].bytes>20_040_000))fail('世界项目中的原件描述无效。')
  if(await hash(new TextEncoder().encode(kinds.map(k=>desc.files[k].sha256).join('\n')))!==desc.digest)fail('世界项目中的原件清单校验不符。')
}
async function checked(bytes,meta){if(bytes.length!==meta.bytes||await hash(bytes)!==meta.sha256)fail('世界书原件不完整，项目尚未导入。')}
export async function attachProjectFiles(backup,bucket,user,maxBytes){
  const sources=archives(backup)
  if(!sources.size)return backup
  const originals={}
  let byteBudget=maxBytes-new TextEncoder().encode(JSON.stringify(backup)).length-256
  for(const [digest,desc] of sources){
    await verifyDesc(desc)
    originals[digest]={}
    for(const kind of kinds){
      const meta=desc.files[kind];if(meta.provided===false)continue
      byteBudget-=4*Math.ceil(meta.bytes/3)+32
      if(byteBudget<0)fail('完整备份含原件后超出单个文件的容量。可先分别下载原件，或减少快照后再导出。',413)
      const obj=await bucket?.get(worldArchiveKey(user,digest,kind))
      if(!obj)fail('原件暂时无法读取，完整导出已暂停。',409)
      const bytes=new Uint8Array(await obj.arrayBuffer());await checked(bytes,meta)
      originals[digest][kind]=encode(bytes)
    }
  }
  if(Object.keys(originals).length)backup.originals=originals
  return backup
}
export async function installProjectFiles(backup,bucket,user){
  const descriptors=archives(backup),pending=[]
  if(Object.keys(backup.originals||{}).some(k=>!descriptors.has(k)))fail('备份含无归属的附件。')
  for(const [digest,desc] of descriptors){
    await verifyDesc(desc)
    const supplied=backup.originals?.[digest]
    if(supplied&&Object.keys(supplied).some(k=>!kinds.includes(k)))fail('备份附件类型无效。')
    for(const kind of kinds){
      const meta=desc.files[kind];if(meta.provided===false)continue
      const key=worldArchiveKey(user,digest,kind),encoded=supplied?.[kind]
      if(typeof encoded==='string'){
        if(encoded.length!==4*Math.ceil(meta.bytes/3))fail('附件长度校验失败。')
        let bytes
        try{bytes=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0))}catch{fail('备份附件编码无效。')}
        await checked(bytes,meta);pending.push({key,bytes})
      }else{
        const obj=await bucket?.get(key)
        if(!obj)fail('此备份缺少世界书原件，请从来源账号重新导出完整项目。',409)
        await checked(new Uint8Array(await obj.arrayBuffer()),meta)
      }
    }
  }
  if(pending.length&&!bucket)fail('原件存储暂不可用。',503)
  // Bytes are immutable and keyed by verified content, so retries may reuse a
  // previous upload. The database project becomes visible after all uploads.
  for(const {key,bytes} of pending)await bucket.put(key,bytes)
}
