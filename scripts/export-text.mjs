import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
const root = path.resolve(import.meta.dirname, '..');
async function walk(directory) {
  const entries=await fs.readdir(directory,{withFileTypes:true});
  const result=[];
  for(const entry of entries.sort((a,b)=>a.name.localeCompare(b.name))) {
    if(['node_modules','.build-cache','dist','.git','.agent8.lock'].includes(entry.name)
      || /^\.env(?:\.|$)|\.(?:zip|log)$/i.test(entry.name)) continue;
    const file=path.join(directory,entry.name);
    if(entry.isDirectory()) result.push(...await walk(file)); else result.push(file);
  }
  return result;
}
const files=await walk(root);
const manifest=JSON.parse(await fs.readFile(path.join(root,'SOURCE-PROVENANCE.json'),'utf8'));
let text='TOUCHLINE Verse8 migration source / game '+manifest.gameVersion
  +'\nUse the binary models and textures from public/assets in the source repository.\n';
for(const file of files){
 const bytes=await fs.readFile(file),relative=path.relative(root,file).replaceAll('\\','/');
 const content=Object.hasOwn(manifest.assets,relative.slice('public/assets/'.length))
   && relative.startsWith('public/assets/')
   ? `BINARY ASSET: use ${relative} from the source repository. ${bytes.length} bytes; SHA256 ${createHash('sha256').update(bytes).digest('hex')}`
   : bytes.toString('utf8');
 text+='\n=== FILE: '+relative+' ===\n'+content+'\n=== END FILE ===\n';
}
await fs.writeFile(path.resolve(root,'../../outputs/Touchline-Verse8-source.txt'),text);
console.log(`Exported ${files.length} text files.`);
