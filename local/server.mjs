import {createServer} from 'node:http'
import {readFile,readdir} from 'node:fs/promises'
import {Readable} from 'node:stream'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {parseArgs} from 'node:util'
import {createWorker} from '../worker.mjs'
import {LibraryError} from '../cloud-store.mjs'
import {openStorage} from './storage.mjs'
import {createPreviewExecutor} from './preview-executor.mjs'
import {clientPath,defaultDirectory,enableClientAccess} from './mcp-access.mjs'
import {createClientMcp} from './mcp-client.mjs'

const host = '127.0.0.1'
const author = 'local-author'
const site = new URL('../site/', import.meta.url)
const assetTypes = {html:'text/html',js:'text/javascript',css:'text/css'}

async function loadAssets() {
  const names = (await readdir(site)).filter(name => Object.hasOwn(assetTypes,name.split('.').at(-1)))
  return Object.fromEntries(await Promise.all(names.map(async name => {
    const data = await readFile(new URL(name,site))
    return ['/'+name,[assetTypes[name.split('.').at(-1)]+'; charset=utf-8',data.toString('base64')]]
  })))
}

async function writeResponse(out,response) {
  const headers = new Headers(response.headers)
  headers.set('Content-Security-Policy',"default-src 'self'; connect-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'")
  headers.set('Cross-Origin-Resource-Policy','same-origin')
  out.writeHead(response.status,Object.fromEntries(headers))
  if (response.body) {
    await new Promise((resolve,reject) => Readable.fromWeb(response.body).on('error',reject).pipe(out).on('finish',resolve).on('close',resolve))
  } else out.end()
}

export async function startStudio({port=4180,directory=defaultDirectory,generate,aiAccess,rotateAiToken=false}={}) {
  if (rotateAiToken&&!aiAccess) throw Error('重置 AI 凭据时请同时指定 --ai-access。')
  const storage = await openStorage(directory)
  let server
  try {
    const worker = createWorker(await loadAssets())
    const generatePreview = createPreviewExecutor({...storage,user:author,generate})
    const access=aiAccess?await enableClientAccess(directory,aiAccess,rotateAiToken):null
    const clientMcp=access?createClientMcp(access,worker,storage,author):null
    let origin
    server = createServer(async (inbound,out) => {
      try {
        const headers = new Headers(inbound.headers)
        if (headers.get('host') !== new URL(origin).host || headers.get('sec-fetch-site') === 'cross-site') {
          return await writeResponse(out,new Response(null,{status:403}))
        }
        const method = inbound.method
        const url = new URL(inbound.url,origin)
        const readOnly = method === 'GET' || method === 'HEAD'
        const connector=url.pathname===clientPath
        const requestOrigin=headers.get('origin')
        const validOrigin=connector ? requestOrigin===null || requestOrigin===origin : readOnly || requestOrigin===origin
        if (url.origin!==origin || !validOrigin) {
          return await writeResponse(out,new Response(null,{status:403}))
        }
        const request = new Request(url,{headers,method,duplex:'half',body:readOnly?undefined:Readable.toWeb(inbound)})
        let response
        if (connector) {
          response=clientMcp?await clientMcp(request,url):new Response(null,{status:404})
        } else if (url.pathname==='/api/local-ai') {
          response=method==='GET'?Response.json({access:access?.mode??null,endpoint:clientPath},{headers:{'Cache-Control':'no-store'}}):new Response(null,{status:405})
        } else if (url.pathname === '/api/preview-draft') {
          if (method !== 'POST') response = new Response(null,{status:405})
          else response = Response.json(await generatePreview(url.searchParams.get('task')))
        } else if (url.pathname === '/api/executors') {
          response = Response.json({message:'设备服务由部署方接入。'}, {status:404})
        } else {
          response = await worker.fetch(request,{...storage,AUTHOR_ID:author})
        }
        await writeResponse(out,response)
      } catch (error) {
        if (out.headersSent) return out.destroy()
        const known = error instanceof LibraryError
        await writeResponse(out,Response.json({message:known?error.message:'本地服务暂不可用。'},{status:known?error.status:500}))
      }
    })
    await new Promise((resolve,reject)=>{
      server.once('error',reject)
      server.listen(port,host,()=>{server.removeListener('error',reject);resolve()})
    })
    origin = 'http://'+host+':'+server.address().port
    return {origin,close:()=>new Promise((resolve,reject)=>server.close(error=>{
      storage.close()
      if (error) reject(error)
      else resolve()
    }))}
  } catch (error) {
    if (server?.listening) server.close()
    storage.close()
    throw error
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const {values} = parseArgs({options:{
    port:{type:'string',default:'4180'},'data-dir':{type:'string'},
    'ai-access':{type:'string'},'rotate-ai-token':{type:'boolean'}
  }})
  const port = Number(values.port)
  if (!Number.isInteger(port) || port<0 || port>65535) throw Error('端口须为 0 至 65535 的整数。')
  const studio = await startStudio({port,directory:values['data-dir'],aiAccess:values['ai-access'],rotateAiToken:values['rotate-ai-token']})
  console.log('白龙书屋 · 架构版 '+studio.origin)
}
