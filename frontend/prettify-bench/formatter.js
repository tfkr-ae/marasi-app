// The benchmark's stand-in formatter: throwaway scanners, known to get some
// JavaScript wrong. Only their speed and the shape of their output matter
// here. Replace this file with the app's formatters once they exist: the
// worker needs only `prettify(text, format)`.
const IND=Array.from({length:200},(_,i)=>"  ".repeat(i)); const ind=d=>IND[Math.min(Math.max(d,0),199)];
function json(s){ const out=[]; let d=0,i=0,n=s.length;
  while(i<n){ const c=s.charCodeAt(i);
    if(c===32||c===9||c===10||c===13){i++;continue}
    if(c===34){ let j=i+1; for(;;){ j=s.indexOf('"',j); if(j<0){j=n;break} let k=j-1; while(s.charCodeAt(k)===92)k--; if((j-k)%2===1){j++;break} j++ } out.push(s.slice(i,j)); i=j; continue }
    if(c===123||c===91){ let j=i+1; while(j<n&&s.charCodeAt(j)<=32)j++; const e=s.charCodeAt(j); if(e===125||e===93){out.push(c===123?"{}":"[]");i=j+1;continue} d++; out.push(s[i],"\n",ind(d)); i++; continue }
    if(c===125||c===93){ d--; out.push("\n",ind(d),s[i]); i++; continue }
    if(c===44){ out.push(",\n",ind(d)); i++; continue }
    if(c===58){ out.push(": "); i++; continue }
    let j=i+1; while(j<n){const e=s.charCodeAt(j); if(e<=32||e===44||e===125||e===93||e===58||e===34)break; j++} out.push(s.slice(i,j)); i=j }
  return out.join("") }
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

const SPACE = (c) => c === 32 || (c >= 9 && c <= 13);

// Whether two texts differ only in whitespace: the spec's check before a
// prettified text may show, so its cost is in the round trip.
function sameButSpace(a, b) {
	let i = 0;
	let j = 0;
	for (;;) {
		while (i < a.length && SPACE(a.charCodeAt(i))) i++;
		while (j < b.length && SPACE(b.charCodeAt(j))) j++;
		if (i >= a.length || j >= b.length) return i >= a.length && j >= b.length;
		if (a.charCodeAt(i++) !== b.charCodeAt(j++)) return false;
	}
}

/** `text` prettified as `format` ("json" or "javascript"), or as it was when anything but whitespace would change. */
export function prettify(text, format) {
	const pretty = format === "json" ? json(text) : js(text);
	return sameButSpace(text, pretty) ? pretty : text;
}
