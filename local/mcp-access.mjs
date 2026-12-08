import {randomBytes,randomUUID,timingSafeEqual} from 'node:crypto'
import {readFile,rename,unlink,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'

export const defaultDirectory=fileURLToPath(new URL('../.local/',import.meta.url))
export const clientPath='/mcp/client'
const tokenFormat=/^[a-zA-Z0-9_-]{43}$/
const tokenPath=directory=>join(directory,'.bailong-mcp-token')
const randomToken=()=>randomBytes(32).toString('base64url')

export async function readClientToken(directory) {
  const token=(await readFile(tokenPath(directory),'utf8')).trim()
  if (!tokenFormat.test(token)) throw Error('本地 AI 连接凭据无效，请重置后再连接。')
  return token
}

export async function enableClientAccess(directory,mode,rotate=false) {
  if (!['read','edit'].includes(mode)) throw Error('AI 权限应为 read 或 edit。')
  const path=tokenPath(directory)
  if (rotate) {
    const temporary=path+'.'+randomUUID()
    await writeFile(temporary,randomToken(),{flag:'wx',mode:0o600})
    try { await rename(temporary,path) }
    catch (error) { await unlink(temporary).catch(()=>{});throw error }
  } else {
    try { await writeFile(path,randomToken(),{flag:'wx',mode:0o600}) }
    catch (error) { if (error.code!=='EEXIST') throw error }
  }
  const token=Buffer.from(await readClientToken(directory))
  return {
    mode,
    accepts(authorization) {
      const candidate=/^Bearer ([a-zA-Z0-9_-]{43})$/i.exec(authorization??'')
      return Boolean(candidate && timingSafeEqual(token,Buffer.from(candidate[1])))
    },
  }
}
