// Explicit loopback provider for standalone browser gates. Never imported by application runtime.
import { createServer } from 'node:http'
const port = Number(process.argv[2])
if(!Number.isInteger(port)||port<1024||port>65535)throw new Error('Pass an unprivileged fixture port')
const records=new Map()
let sends=0,sendRequests=0,lookups=0
const server=createServer(async(req,res)=>{
  try{
    if(req.headers.authorization!=='Bearer isolated-read-only-lookup-fixture'){res.statusCode=401;res.end();return}
    const path=new URL(req.url,'http://localhost').pathname
    if(req.method==='GET'&&path==='/stats'){res.setHeader('content-type','application/json');res.end(JSON.stringify({sends,sendRequests,lookups}));return}
    if(req.method==='POST'&&path==='/emails'){
      sendRequests++
      let raw='';for await(const part of req){raw+=part.toString();if(Buffer.byteLength(raw)>2_500_000){res.statusCode=413;res.end();return}}
      const body=JSON.parse(raw),key=String(req.headers['idempotency-key']??'')
      if(!/^email\/[A-Za-z0-9_-]+$/.test(key)||!Array.isArray(body.to)||body.to.length!==1){res.statusCode=422;res.end();return}
      const id=`lookup_${key.slice(6)}`
      if(!records.has(id)){sends++;records.set(id,{object:'email',id,to:body.to,cc:[],bcc:[],created_at:new Date().toISOString(),tags:body.tags,last_event:'delivered',html:'Declared local provider fixture body'})}
      res.setHeader('content-type','application/json');res.end(JSON.stringify({id}));return
    }
    if(req.method==='GET'&&/^\/emails\/lookup_[A-Za-z0-9_-]+$/.test(path)){
      lookups++;const record=records.get(decodeURIComponent(path.split('/').at(-1)))
      if(!record){res.statusCode=404;res.end();return}
      res.setHeader('content-type','application/json');res.end(JSON.stringify(record));return
    }
    res.statusCode=404;res.end()
  }catch{res.statusCode=400;res.end()}
})
server.listen(port,'127.0.0.1',()=>process.stdout.write(`STUVIN declared email provider fixture ready on loopback port ${port}\n`))
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{server.closeAllConnections();server.close(()=>process.exit(0))})
