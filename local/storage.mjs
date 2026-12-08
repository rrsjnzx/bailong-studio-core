import {createHash} from 'node:crypto'
import {mkdir,readdir,readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'

function transaction(database, operation) {
  database.exec('BEGIN IMMEDIATE')
  try {
    const result = operation()
    database.exec('COMMIT')
    return result
  } catch (error) {
    database.exec('ROLLBACK')
    throw error
  }
}

const schema = new URL('../drizzle/', import.meta.url)

export async function openStorage(directory) {
  await mkdir(directory, {recursive:true})
  const database = new DatabaseSync(join(directory,'studio.sqlite'))
  try {
    database.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000')
    database.exec('CREATE TABLE IF NOT EXISTS local_migrations (name TEXT PRIMARY KEY)')
    const applied = database.prepare('SELECT 1 FROM local_migrations WHERE name = ?')
    const register = database.prepare('INSERT INTO local_migrations (name) VALUES (?)')
    const files = (await readdir(schema)).filter(name => name.endsWith('.sql')).sort()
    for (const name of files) {
      if (applied.get(name)) continue
      const ddl = await readFile(new URL(name,schema),'utf8')
      transaction(database, () => {
        if (!applied.get(name)) {
          database.exec(ddl)
          register.run(name)
        }
      })
    }
    database.exec('CREATE TABLE IF NOT EXISTS local_objects (key TEXT PRIMARY KEY, etag TEXT NOT NULL, body BLOB NOT NULL)')
    const DB = {
      prepare(sql) {
        const statement = database.prepare(sql)
        return {
          bind(...values) {
            return {
              first(field) {
                const row = statement.get(...values)
                return field ? row?.[field] ?? null : row ?? null
              },
              all: () => ({results:statement.all(...values)}),
              run: () => ({meta:statement.run(...values)})
            }
          }
        }
      },
      batch(operations) {
        return transaction(database, () => operations.map(operation => operation.run()))
      }
    }
    const head = database.prepare('SELECT etag FROM local_objects WHERE key = ?')
    const find = database.prepare('SELECT etag,body FROM local_objects WHERE key = ?')
    const save = database.prepare('INSERT INTO local_objects(key,etag,body) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET etag=excluded.etag,body=excluded.body')
    const BUCKET = {
      head: key => head.get(key) ?? null,
      get(key,{range}={}) {
        const row = find.get(key)
        if (!row) return null
        const {offset=0,length=row.body.byteLength} = range || {}
        const blob = new Blob([row.body.subarray(offset,offset+length)])
        return {etag:row.etag,body:blob.stream(),text:()=>blob.text(),json:async()=>JSON.parse(await blob.text()),arrayBuffer:()=>blob.arrayBuffer()}
      },
      async put(key,value,{onlyIf}={}) {
        const bytes = Buffer.from(await new Response(value).arrayBuffer())
        const etag = createHash('sha256').update(bytes).digest('hex')
        return transaction(database, () => {
          const existing = head.get(key)?.etag
          if (onlyIf?.etagDoesNotMatch === '*' && existing) return null
          if (onlyIf?.etagMatches && onlyIf.etagMatches !== existing) return null
          save.run(key,etag,bytes)
          return {key,etag}
        })
      }
    }
    return {DB,BUCKET,close:()=>database.close()}
  } catch (error) {
    database.close()
    throw error
  }
}
