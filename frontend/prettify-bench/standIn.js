// The benchmark's stand-in for the JavaScript formatter the app doesn't have
// yet: a throwaway scanner, known to get some JavaScript wrong. Only its
// speed and the shape of its output matter here. Delete this file and
// standIn.worker.js, and their use in main.js, once `FORMATTERS`
// (src/lib/prettify/formatters.js) has `js`.
import { FORMATTERS, canPrettify } from "../src/lib/prettify/formatters.js";

const IND=Array.from({length:200},(_,i)=>"  ".repeat(i)); const ind=d=>IND[Math.min(Math.max(d,0),199)];
const ID=/[\w$\u0080-\uffff]+/y, KW=new Set(["return","typeof","case","in","of","delete","void","throw","new","else","do","instanceof","yield","await"]);
function js(s){ const out=[]; let i=0,n=s.length,d=0,prev="",par=[]; // par: paren stack; ";" inside for(...) does not break
  const tpl=j=>{ for(;j<n;j++){ const c=s[j]; if(c==="\\")j++; else if(c==="`")return j+1; else if(c==="$"&&s[j+1]==="{"){ let b=1; j+=2; for(;j<n&&b;j++){ const e=s[j]; if(e==="`")j=tpl(j+1)-1; else if(e==="{")b++; else if(e==="}")b--; else if(e==='"'||e==="'"){ for(j++;j<n&&s[j]!==e;j++) if(s[j]==="\\")j++ } } j-- } } return n };
  while(i<n){ const c=s[i];
    if(c===" "||c==="\t"){ out.push(" "); while(s[i]===" "||s[i]==="\t")i++; continue }
    if(c==="\n"||c==="\r"){ out.push("\n",ind(d)); while(/\s/.test(s[i]??""))i++; continue }
    if(c==='"'||c==="'"){ let j=i+1; for(;j<n&&s[j]!==c;j++) if(s[j]==="\\")j++; out.push(s.slice(i,j+1)); i=j+1; prev='"'; continue }
    if(c==="`"){ const j=tpl(i+1); out.push(s.slice(i,j)); i=j; prev='"'; continue }
    if(c==="/"){ if(s[i+1]==="/"){ let j=s.indexOf("\n",i); if(j<0)j=n; out.push(s.slice(i,j)); i=j; continue } if(s[i+1]==="*"){ let j=s.indexOf("*/",i+2); j=j<0?n:j+2; out.push(s.slice(i,j)); i=j; continue }
      if(prev===""||KW.has(prev)||/^[({[,;=:?!&|+\-*%~^<>}]$/.test(prev)){ let j=i+1,cl=false; for(;j<n;j++){ const e=s[j]; if(e==="\\")j++; else if(e==="[")cl=true; else if(e==="]")cl=false; else if(e==="/"&&!cl)break } j++; while(/[a-z]/.test(s[j]??""))j++; out.push(s.slice(i,j)); i=j; prev='"'; continue } }
    ID.lastIndex=i; const m=ID.exec(s); if(m){ out.push(m[0]); prev=m[0]; i=ID.lastIndex; continue }
    if(c==="{"){ if(s[i+1]==="}"){out.push("{}");i+=2;prev="}";continue} d++; par.push("{"); out.push("{\n",ind(d)) }
    else if(c==="}"){ d--; par.pop(); out.push("\n",ind(d),"}"); const e=s[i+1]; if(e&&!/[;,)\].(\s}]/.test(e)) out.push("\n",ind(d)) }
    else if(c==="("||c==="["){ par.push(c); out.push(c) } else if(c===")"||c==="]"){ par.pop(); out.push(c) }
    else if(c===";"){ out.push(";"); if(par[par.length-1]!=="(") out.push("\n",ind(d)); }
    else if(c===","&&par[par.length-1]==="{"){ out.push(",\n",ind(d)) }
    else out.push(c);
    prev=c; i++ }
  return out.join("") }

/** Whether the stand-in is needed for this body format. */
export const standsIn = (format) => format === "js" && !canPrettify("js");

/** Adds the stand-in to the app's formatters, in this thread. */
export function addStandIn() {
	FORMATTERS.js ??= js;
}
