import { readdir, readFile } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'
const budget=2_000_000
let bytes=0,transferred=0,files=0
async function scan(path) {
  for(const item of await readdir(path,{withFileTypes:true})){
    const child=path+'/'+item.name
    if(item.isDirectory()){await scan(child);continue}
    const contents=await readFile(child)
    bytes+=contents.byteLength
    transferred+=/\.(js|html|css|svg|json)$/.test(child)?gzipSync(contents,{level:9}).byteLength:contents.byteLength
    files++
  }
}
await scan('dist')
console.log({files,bytes,estimatedTransfer:transferred,budget})
if(transferred>budget)process.exitCode=1
