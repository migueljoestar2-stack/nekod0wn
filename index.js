// nekodown - Cloudflare Worker (cole inteiro no editor do Worker e toque em Deploy)
// Rotas:  /info?url=LINK&mode=video|mp3  ->  {url, nome}     |     /f?u=..&s=..  ->  baixa o arquivo (com CORS)
const SEGREDO = "c216a4bf5220d6e2ae99c76673cb73b5"; // só assina os links de download; pode deixar assim
const UA = "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36";
const UA_VR = "com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip";
const CORS = {
  "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Expose-Headers": "Content-Length, Content-Range, Accept-Ranges, Content-Type",
};
const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...CORS, "Content-Type": "application/json; charset=utf-8" } });
const b64 = s => btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64 = s => atob(s.replace(/-/g, "+").replace(/_/g, "/"));
async function assinar(t) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(SEGREDO), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const s = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(t));
  return [...new Uint8Array(s)].map(x => x.toString(16).padStart(2, "0")).join("").slice(0, 32);
}
async function jf(u, opt) {
  opt = opt || {};
  const r = await fetch(u, { ...opt, headers: { "User-Agent": UA, Accept: "application/json", ...(opt.headers || {}) }, signal: AbortSignal.timeout(25000) });
  const t = await r.text();
  try { return JSON.parse(t); } catch (e) { throw new Error("HTTP " + r.status + " sem JSON"); }
}
const limpa = t => String(t || "nekodown").replace(/[\\/:*?"<>|\n\r]+/g, "").trim().slice(0, 80) || "nekodown";

/* ---------- leitor tolerante de respostas de APIs ---------- */
const SOCIAL = /(^|\.)(youtube\.com|youtu\.be|instagram\.com|facebook\.com|fb\.watch|fb\.com|tiktok\.com|twitter\.com|x\.com)$/i;
const RUIM = /thumb|cover|avatar|preview|icon|poster|profile|author|music_info/i;
function ehMidia(v, k, link) {
  if (typeof v !== "string" || !/^https?:\/\//.test(v) || v === link) return false;
  if (RUIM.test(k || "") || /\.(jpe?g|webp|png|gif|svg)(\?|$)/i.test(v)) return false;
  try { if (SOCIAL.test(new URL(v).hostname) && !/\.(mp4|m4a|mp3|webm)(\?|$)/i.test(v)) return false; } catch (e) { return false; }
  return true;
}
function extrair(o, link) {
  const out = [], vistos = new Set();
  (function w(v, k) {
    if (typeof v === "string") { if (ehMidia(v, k, link) && !vistos.has(v)) { vistos.add(v); out.push({ url: v, k: k || "" }); } }
    else if (Array.isArray(v)) v.forEach(x => w(x, k));
    else if (v && typeof v === "object") {
      const q = [v.quality, v.resolution, v.label, v.format, v.type].filter(x => typeof x === "string" || typeof x === "number").join(" ");
      for (const [kk, x] of Object.entries(v)) w(x, typeof x === "string" ? kk + " " + q : kk);
    }
  })(o);
  return out;
}
function melhor(l, mp3) {
  if (mp3) { const a = l.find(x => /mp3|m4a|audio|opus/i.test(x.k + x.url)); if (a) return a.url; }
  return (l.find(x => /hd|1080|720|high|best/i.test(x.k)) || l[0]).url;
}
const tituloDe = j => (j && ((j.result && j.result.title) || j.title || (j.data && j.data.title) || (j.result && j.result.metadata && j.result.metadata.title))) || "";
const api = (nome, montar, soVideo) => async (link, mp3) => {
  const j = await jf(montar(encodeURIComponent(link), mp3));
  if (!j || j.status === false || j.success === false || j.error || (typeof j.status === "string" && /err|fail/i.test(j.status)))
    throw new Error(nome + ": recusou " + String((j && (j.message || j.error)) || "").slice(0, 40));
  const l = extrair(j, link);
  if (!l.length) throw new Error(nome + ": sem link");
  return { url: melhor(l, mp3), nome: tituloDe(j), via: nome, ext: mp3 && soVideo ? "mp4" : null };
};
const VR = "https://api.vreden.my.id/api/v1/download/", NK = "https://api.nekolabs.web.id/downloader/",
  NX = "https://api.nexray.web.id/downloader/", DL = "https://api.deline.web.id/downloader/", RZ = "https://api.ryzumi.vip/api/downloader/";
const YT = [
  api("vreden-yt", (e, a) => VR + (a ? "youtube/audio?url=" + e + "&quality=128" : "youtube/video?url=" + e + "&quality=720")),
  api("vreden-yt-360", (e, a) => VR + (a ? "youtube/audio?url=" + e + "&quality=192" : "youtube/video?url=" + e + "&quality=360")),
  api("nekolabs-yt", (e, a) => NK + "youtube/v1?url=" + e + "&format=" + (a ? "mp3" : "720")),
  api("nexray-yt", (e, a) => NX + (a ? "ytmp3" : "ytmp4") + "?url=" + e),
  api("deline-yt", (e, a) => DL + (a ? "ytmp3" : "ytmp4") + "?url=" + e),
  api("ryzumi-yt", (e, a) => RZ + (a ? "ytmp3" : "ytmp4") + "?url=" + e),
];
const IG = [
  api("vreden-ig", e => VR + "instagram?url=" + e, true), api("vreden-ig-v0", e => "https://api.vreden.my.id/api/igdl?url=" + e, true),
  api("nekolabs-ig", e => NK + "instagram?url=" + e, true), api("nexray-ig", e => NX + "instagram?url=" + e, true),
  api("deline-ig", e => DL + "instagram?url=" + e, true), api("ryzumi-ig", e => RZ + "igdl?url=" + e, true),
];
const FB = [
  api("vreden-fb", e => VR + "facebook?url=" + e, true), api("vreden-fb-v0", e => "https://api.vreden.my.id/api/fbdl?url=" + e, true),
  api("nekolabs-fb", e => NK + "facebook?url=" + e, true), api("nexray-fb", e => NX + "facebook?url=" + e, true),
  api("deline-fb", e => DL + "facebook?url=" + e, true), api("ryzumi-fb", e => RZ + "fbdl?url=" + e, true),
];
const XA = [api("vreden-x", e => VR + "twitter?url=" + e, true), api("nekolabs-x", e => NK + "twitter?url=" + e, true)];
const TT = [api("vreden-tt", e => VR + "tiktok?url=" + e), api("nekolabs-tt", e => NK + "tiktok?url=" + e)];

/* ---------- extratores próprios (rodam no Worker, sem CORS) ---------- */
async function tikwm(link, mp3) {
  const j = await jf("https://www.tikwm.com/api/?hd=1&url=" + encodeURIComponent(link));
  const d = j && j.data; if (!d) throw new Error("tikwm: sem dados");
  const url = mp3 ? d.music : (d.hdplay || d.play); if (!url) throw new Error("tikwm: sem link");
  return { url: url.startsWith("http") ? url : "https://www.tikwm.com" + url, nome: d.title, via: "tikwm", ext: mp3 ? "mp3" : "mp4" };
}
async function fxtwitter(link, mp3) {
  const id = (link.match(/status\/(\d+)/) || [])[1]; if (!id) throw new Error("fx: sem id");
  const j = await jf("https://api.fxtwitter.com/i/status/" + id);
  const m = j && j.tweet && j.tweet.media; const v = m && m.videos && m.videos[0];
  if (!v || !v.url) throw new Error("fx: sem vídeo");
  return { url: v.url, nome: (j.tweet.text || "").slice(0, 60), via: "fxtwitter", ext: "mp4" };
}
async function ytInnertube(link, mp3) {
  const id = (link.match(/(?:v=|youtu\.be\/|shorts\/|embed\/|live\/)([\w-]{11})/) || [])[1]; if (!id) throw new Error("yt: sem id");
  const r = await fetch("https://www.youtube.com/youtubei/v1/player?prettyPrint=false", {
    method: "POST", signal: AbortSignal.timeout(25000),
    headers: { "Content-Type": "application/json", "User-Agent": UA_VR, "X-YouTube-Client-Name": "28", "X-YouTube-Client-Version": "1.60.19" },
    body: JSON.stringify({ videoId: id, contentCheckOk: true, racyCheckOk: true,
      context: { client: { clientName: "ANDROID_VR", clientVersion: "1.60.19", deviceMake: "Oculus", deviceModel: "Quest 3", androidSdkVersion: 32, osName: "Android", osVersion: "12L", hl: "pt" } } }),
  });
  const d = await r.json();
  const sd = d.streamingData; if (!sd) throw new Error("yt: " + ((d.playabilityStatus && d.playabilityStatus.reason) || "sem streams").slice(0, 60));
  const titulo = d.videoDetails && d.videoDetails.title;
  if (mp3) {
    const a = (sd.adaptiveFormats || []).filter(x => x.url && /^audio\/mp4/.test(x.mimeType)).sort((x, y) => y.bitrate - x.bitrate)[0];
    if (!a) throw new Error("yt: sem áudio");
    return { url: a.url, nome: titulo, via: "yt-innertube", ext: "m4a" };
  }
  const f = (sd.formats || []).filter(x => x.url).sort((x, y) => (y.height || 0) - (x.height || 0))[0];
  if (!f) throw new Error("yt: sem vídeo com áudio");
  return { url: f.url, nome: titulo, via: "yt-innertube", ext: "mp4" };
}
const desc = s => JSON.parse('"' + s + '"');
async function igEmbed(link, mp3) {
  const sc = (link.match(/instagram\.com\/(?:[\w.]+\/)?(?:p|reel|reels|tv)\/([\w-]+)/) || [])[1]; if (!sc) throw new Error("ig: sem código");
  const r = await fetch("https://www.instagram.com/p/" + sc + "/embed/captioned/", { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(20000) });
  const h = (await r.text()).replace(/\\\\\//g, "/").replace(/\\\//g, "/").replace(/\\u0026/g, "&");
  const m = h.match(/video_url\\?"\s*:\s*\\?"(https:[^"\\]+)/); if (!m) throw new Error("ig: sem vídeo no embed");
  return { url: m[1], nome: "instagram_" + sc, via: "ig-embed", ext: "mp4" };
}
async function fbScrape(link, mp3) {
  const r = await fetch(link, { headers: { "User-Agent": UA, "Accept-Language": "en-US,en;q=0.9" }, redirect: "follow", signal: AbortSignal.timeout(20000) });
  const h = await r.text();
  const m = h.match(/"browser_native_hd_url":"([^"]+)"/) || h.match(/"browser_native_sd_url":"([^"]+)"/) || h.match(/hd_src:"([^"]+)"/) || h.match(/sd_src:"([^"]+)"/);
  if (!m) throw new Error("fb: sem vídeo na página");
  return { url: desc(m[1]), nome: "facebook", via: "fb-scrape", ext: "mp4" };
}

/* ---------- rotas ---------- */
async function info(u) {
  const link = u.searchParams.get("url") || "", mp3 = u.searchParams.get("mode") === "mp3";
  let host; try { host = new URL(link).hostname.replace(/^www\./, ""); } catch (e) { return J({ erro: "link inválido" }, 400); }
  let fns;
  if (/(^|\.)tiktok\.com$/.test(host)) fns = [tikwm, ...TT];
  else if (/^(mobile\.)?(twitter|x)\.com$/.test(host)) fns = mp3 ? XA : [fxtwitter, ...XA];
  else if (/(^|\.)(youtube\.com|youtu\.be)$/.test(host)) fns = [ytInnertube, ...YT];
  else if (/(^|\.)instagram\.com$/.test(host)) fns = [igEmbed, ...IG];
  else if (/(^|\.)(facebook\.com|fb\.watch|fb\.com)$/.test(host)) fns = [fbScrape, ...FB];
  else return J({ erro: "rede não suportada" }, 400);
  const falhas = [];
  try {
    const r = await Promise.any(fns.map(f => f(link, mp3).catch(e => { falhas.push(String((e && e.message) || e).slice(0, 80)); throw e; })));
    const t = b64(r.url), s = await assinar(t);
    const ext = r.ext || (mp3 ? "mp3" : "mp4");
    return J({ url: u.origin + "/f?u=" + t + "&s=" + s, nome: limpa(r.nome) + "." + ext, via: r.via });
  } catch (e) {
    return J({ erro: "nenhuma fonte respondeu: " + falhas.join(" | ") }, 502);
  }
}
async function arquivo(req, u) {
  const t = u.searchParams.get("u") || "", s = u.searchParams.get("s") || "";
  if (s !== await assinar(t)) return new Response("assinatura inválida", { status: 403, headers: CORS });
  const alvo = unb64(t);
  const h = { "User-Agent": /googlevideo/.test(alvo) ? UA_VR : UA };
  const rg = req.headers.get("Range"); if (rg) h.Range = rg;
  const r = await fetch(alvo, { headers: h, redirect: "follow" });
  const oh = new Headers(CORS);
  for (const k of ["Content-Type", "Content-Length", "Content-Range", "Accept-Ranges"]) if (r.headers.get(k)) oh.set(k, r.headers.get(k));
  return new Response(r.body, { status: r.status, headers: oh });
}
export default {
  async fetch(req) {
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    const u = new URL(req.url);
    try {
      if (u.pathname === "/f") return await arquivo(req, u);
      if (u.pathname === "/info") return await info(u);
    } catch (e) { return J({ erro: String((e && e.message) || e).slice(0, 200) }, 500); }
    return J({ ok: true, nome: "nekodown servidor" });
  },
};
