// Package tracked files after the existing legal build. Never serve the checkout.
import {execFileSync} from 'node:child_process';
import {copyFileSync, mkdirSync, lstatSync} from 'node:fs';
import {dirname, join} from 'node:path';

const output='dashboard-public';
mkdirSync(output); // Fail closed on stale artifacts.
const files=execFileSync('git',['ls-files','-z'],{encoding:'utf8'}).split('\0');
for(const path of files){
  if(!path || /^(private-development|docs|templates|\.github|dashboard-public)\//.test(path)) continue;
  if(path.startsWith("supabase/migrations/") && path.includes("_room_ready_")) continue;
  if(!lstatSync(path).isFile()) throw Error('Unexpected publish input: '+path);
  const dest=join(output,path);
  mkdirSync(dirname(dest),{recursive:true});
  copyFileSync(path,dest);
}
