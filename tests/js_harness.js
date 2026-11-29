// Runs the page's own pipeline (the engine block of web/index.html) in node on raw RGBA, prints the index grid as JSON.
// usage: node js_harness.js <index.html> <rgba.bin> <w> <h> '<json options>'
const fs = require("fs");
const [,, html, bin, w, h, optJson] = process.argv;
const txt = fs.readFileSync(html, "utf8");
const a = txt.indexOf("/* ---------- OKLab"), b = txt.indexOf("/* ---------- UI ---------- */");
const presets = txt.slice(txt.indexOf("const PRESETS"), txt.indexOf("const BAYER"));
const bayer = txt.slice(txt.indexOf("const BAYER"), txt.indexOf("\n", txt.indexOf("const BAYER")));
const engine = txt.slice(a, b);
const body = `"use strict"; const SUB=4, MAXSRC=1600; ${presets}\n${bayer}\n${engine}
const d = RGBA, W=${+w}, H=${+h}, n=W*H;
const pl=new Float32Array(n), pa=new Float32Array(n), pb=new Float32Array(n), al=new Float32Array(n), t=new Float64Array(3);
for (let i=0;i<n;i++){ const A=d[i*4+3]/255; al[i]=A; if(A>0){ rgb2lab(d[i*4]/255,d[i*4+1]/255,d[i*4+2]/255,t,0); pl[i]=t[0]*A; pa[i]=t[1]*A; pb[i]=t[2]*A; } }
src = {w:W,h:H,pl,pa,pb,al}; cache={key:"",grid:null};
const o = Object.assign({cells:64,colors:16,palette:"auto",dither:false,edges:.6,vivid:1,contrast:1,sat:1,gamma:1,levels:false,square:false,bg:false}, OPT);
const r = pixelate(o);
return {W:r.W,H:r.H,idx:Array.from(r.idx),pal:r.pal};`;
const f = new Function("RGBA", "OPT", body);
const out = f(fs.readFileSync(bin), JSON.parse(optJson || "{}"));
process.stdout.write(JSON.stringify(out));
