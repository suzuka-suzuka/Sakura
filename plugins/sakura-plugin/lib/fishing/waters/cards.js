import fs from "node:fs/promises";
import path from "node:path";
import { pluginresources } from "../../path.js";
import { getEncounterFontData, renderFishingHtml } from "../encounterImages.js";
import { getShinyFishImagePath } from "../shinyImage.js";
import { EVOLUTION, fishName, locationName } from "./catalog.js";
import { CLUES, CLUE_TARGET } from "./story.js";
import { RAID_STAGES } from "./raid.js";
import { GROWTH_NEEDED } from "./aquarium.js";

const root = path.join(pluginresources, "fish");
const escape = value => String(value ?? "").replace(/[&<>"']/gu, char => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[char]);

async function asset(key, shiny = false, gilded = false) {
  const scene = key.startsWith("%");
  const kind = scene || key.startsWith("@") ? "waters" : "img";
  const id = key.replace(/^[@%]/, "");
  if (!/^[a-z_0-9]+$/.test(id)) throw new Error("海域图片编号无效");
  const ext = scene ? "webp" : "png";
  const file = path.join(root, kind, `${id}.${ext}`);
  const target = shiny || gilded ? await getShinyFishImagePath(id, { gilded }).catch(() => null) : null;
  const data = await fs.readFile(target || file);
  return `data:image/${ext};base64,${data.toString("base64")}`;
}

const styles = `
*{box-sizing:border-box}body {margin:0;background:#09283b;color:#173d4d;font-family:Waters,'Microsoft YaHei','Noto Sans CJK SC',sans-serif}
.card{width:1000px;background:#f6f5ed;overflow:hidden}img{display:block;object-fit:contain}
header{position:relative;background-size:cover;background-position:center;isolation:isolate;padding:38px 45px 30px;min-height:205px;color:#fff}
header:before{content:"";position:absolute;inset:0;background:linear-gradient(90deg,#071c30f5 0%,#082e46de 40%,#07243828 85%);z-index:-1}
.eyebrow{font-size:18px;letter-spacing:4px;color:#97eee1;line-height:1.2}
h1{margin:11px 0 9px;font-size:52px;line-height:1.18;letter-spacing:3px}
.subtitle{font-size:23px;color:#e4f2ed;line-height:1.45;max-width:690px;overflow-wrap:anywhere}
.hero{position:absolute;right:65px;top:12px;height:186px;width:225px;filter:drop-shadow(0 9px 12px #031d4270)}
.list{padding:6px 36px 13px}
.row{display:flex;gap:23px;position:relative;align-items:center;padding:18px 0;border-bottom:1px solid #0f465424;min-height:102px}
.row:last-child{border:0}.row img{height:78px;width:89px}.row img.scene{object-fit:cover;width:140px;border-radius:9px}
.text{min-width:0;flex:1}h2,p{margin:0}h2{font-size:26px;line-height:1.3;color:#163d4b}
.row p,.note{line-height:1.48;font-size:21px;color:#486777;white-space:pre-wrap;overflow-wrap:anywhere;margin-top:4px}
.value{font-size:21px;line-height:1.4;color:#066d69;max-width:38%;text-align:right}
footer{position:relative;background:#123d50;color:#e1f6ee;padding:23px 37px;font-size:22px;white-space:pre-wrap;line-height:1.6;border-top:5px solid #e5b466}
.compact{display:grid;grid-template-columns:1fr 1fr;gap:0 26px;padding-left:27px;padding-right:27px}
.compact .row{padding:18px 0;gap:16px;align-items:center}
.compact .row img{width:80px;height:80px}.compact p{font-size:20px}.compact h2{font-size:25px}
.compact .value{display:block;margin-top:3px;font-size:19px;max-width:none;text-align:left}.muted{filter:saturate(.35);opacity:.74}
.rail{background:#123d50;display:flex;color:#afc7cf;padding:16px 37px;font-size:20px;align-items:center;justify-content:space-between}
.rail b{font-weight:400}.rail b.lit{color:#fdcf83}.rail b.active{color:white;border-bottom:3px solid #63e0cc}
.meters{display:grid;grid-template-columns:1.5fr 1fr 1fr;gap:38px;background:#e2eeeb;padding:21px 36px 24px}
.meters p{font-size:21px;display:flex;justify-content:space-between;line-height:1.4}
.meters i{display:block;height:12px;background:#b2cecc;margin-top:9px;border-radius:6px;overflow:hidden}
.meters i span{display:block;height:100%;background:#3b73ac;border-radius:6px}
.meters div:nth-child(2) i span{background:#138777}.meters div:nth-child(3) i span{background:#bd552c}
.chart{position:relative;height:324px;margin:0;color:#effff7;background-size:cover;background-position:center}
.chart line{stroke:#e8f8ff76;stroke-width:3;stroke-dasharray:8 7}.chart line.lit{stroke:#ffc577;stroke-width:5;stroke-dasharray:none}
.node{position:absolute;display:flex;gap:10px;align-items:center;justify-content:center;transform:translate(-50%,-50%);background:#09283de8;border:2px solid #86cacf9e;
width:174px;height:54px;border-radius:28px;font-size:23px}.node.lit{border-color:#f3c777;color:#ffe8b2}.node img{width:43px;height:43px}
.chart .boat{position:absolute;left:425px;top:111px;width:150px;height:98px;filter:drop-shadow(0 12px 10px #020e2eaa)}
.gallery{width:1184px;color:#ddf5f7;background:#09273a}
.gallery .top{display:flex;align-items:center;justify-content:space-between;padding:27px 36px;gap:18px}
.gallery h1{display:flex;font-size:36px;color:#fff;margin:0;white-space:nowrap;max-width:695px;min-width:0}
.gallery h1 span{min-width:0;overflow:hidden;text-overflow:ellipsis;margin-right:8px}
.gallery .subtitle{font-size:21px;color:#a4e4e4;flex:none}
.water{width:100%;height:392px;position:relative;isolation:isolate;overflow:hidden;background-size:cover;background-position:center;border-block:3px solid #7cdad785}
.water .decoration,.water .shadow,.water .fish,.water .bubble,.water .glint{position:absolute}
.decoration{bottom:-5px;z-index:1;height:107px;width:152px;object-position:bottom}
.water .fish{transform:translate(-50%,-50%);filter:drop-shadow(0 10px 6px #02143450);z-index:2}
.water .fish>img{width:100%;height:100%}
.water .fish>.scale{width:30px;height:30px;position:absolute;right:7%;bottom:4%;filter:drop-shadow(0 0 5px #fff6a5)}
.fish .crown{position:absolute;top:0;left:46%;width:34px;filter:drop-shadow(0 2px 3px #1e180e8a);transform:translate(-50%,-14%)}
.shadow{width:700px;height:365px;left:230px;top:26px;opacity:.15;filter:brightness(.1) blur(4px);z-index:-1}
.bubble{border:2px solid #edfffda3;border-radius:50%;box-shadow:inset 2px 2px 3px #e0fffb55}
.glint{font:30px Georgia;color:#fff4ac;text-shadow:0 0 9px #ffef81}
.water .moon{position:absolute;top:-23px;left:43%;width:158px;height:79px;border-radius:50%;background:#fff6dabf;box-shadow:0 0 60px 40px #f1f7dd77;filter:blur(3px)}
.gallery .plates{padding:12px 33px 20px;display:grid;grid-template-columns:repeat(3,1fr);gap:0 25px}
.plate{display:flex;align-items:center;gap:11px;min-width:0;padding:17px 0;border-bottom:1px solid #8dcbce42}
.plate img{width:70px;height:70px}.plate h2{font-size:23px;color:#f2fcff;overflow-wrap:anywhere}
.plate p{font-size:19px;color:#a6c8d3;margin-top:5px;line-height:1.35}.plate .quality{color:#ffd291}
.gallery footer{font-size:21px;border:0;background:#11384a;padding:18px 35px}
.empty{font-size:25px;color:#a7d3dc;text-align:center;padding:26px}
`;

async function chart(marks, bg) {
  const points = [[235, 62], [505, 47], [775, 62], [775, 257], [505, 275], [235, 257]];
  const lines = points.map(([x, y], i) => {
    const [nextX, nextY] = points[(i + 1) % points.length];
    return `<line x1="${x}" y1="${y}" x2="${nextX}" y2="${nextY}" class="${marks[i] >= CLUE_TARGET ? "lit" : ""}"/>`;
  });
  const nodes = await Promise.all(points.map(async ([x, y], i) => `
    <div class="node ${marks[i] >= CLUE_TARGET ? "lit" : ""}" style="left:${x}px;top:${y}px">
    <img src="${await asset(CLUES[i][0])}">${locationName(CLUES[i][1])}</div>`));
  return `<div class="chart" style="background-image:linear-gradient(#04193444,#071a39aa),url(${bg})">
    <svg width="1000" height="324">${lines.join("")}</svg>
    <img class="boat" src="${await asset("@skiff")}">${nodes.join("")}</div>`;
}

async function listMarkup(panel, bg) {
  const items = await Promise.all(panel.rows.map(async ([id, title, detail, value]) => {
    const meta = value ? `<div class="value">${escape(value)}</div>` : "";
    return `<article class="row"><img class="${id.startsWith("%") ? "scene" : ""} ${value?.startsWith("未") ? "muted" : ""}" src="${await asset(id)}">
      <div class="text"><h2>${escape(title)}</h2><p>${escape(detail)}</p>${panel.compact ? meta : ""}</div>${panel.compact ? "" : meta}</article>`;
  }));
  const rail = panel.stage == null ? "" : `<div class="rail">${RAID_STAGES.map((s, i) =>
    `<b class="${panel.stage === i ? "active" : panel.stage > i ? "lit" : ""}">${i + 1}　${s}</b>`).join(" · ")}</div>`;
  const meters = panel.meters?.length ? `<div class="meters">${panel.meters.map(([label, n, max]) =>
    `<div><p>${escape(label)}<b>${escape(n)} / ${escape(max)}</b></p><i><span style="width:${100 * n / max}%"></span></i></div>`
  ).join("")}</div>` : "";
  return `<main class="card"><header style="background-image:url(${bg})">
    <div class="eyebrow">樱花渔社　/　海域手记</div><h1>${escape(panel.title)}</h1>
    <p class="subtitle">${escape(panel.subtitle)}</p>
    ${panel.hero ? `<img class="hero" src="${await asset(panel.hero)}">` : ""}</header>
    ${panel.map ? await chart(panel.map, await asset("%ruins")) : ""}${rail}${meters}
    <section class="list ${panel.compact ? "compact" : ""}">${items.join("")}</section>
    <footer>${escape(panel.footer)}</footer></main>`;
}

const crown = `<svg class="crown" viewBox="0 0 36 26"><path d="M2 4L11 12L18 2L25 12L34 4L30 22H6Z" fill="#ffd357" stroke="#875221" stroke-width="2"/><path d="M6 19H30" stroke="#fff3ae" stroke-width="2"/></svg>`;

async function tankMarkup(panel, bg) {
  const { tank } = panel;
  const slots = [
    [[50, 49]], [[32, 40], [67, 59]], [[21, 36], [50, 62], [79, 37]],
    [[19, 32], [61, 31], [41, 65], [81, 62]],
    [[19, 30], [50, 30], [81, 30], [35, 70], [65, 70]],
    [[18, 30], [46, 30], [74, 30], [28, 67], [57, 67], [84, 67]],
  ][tank.rows.length - 1];
  const fish = await Promise.all(tank.rows.map(async (row, i) => {
    const origin = JSON.parse(row.origin);
    const source = await asset(row.fish_id, row.shiny, origin.gold);
    const [x, y] = slots[i];
    const size = Math.round((tank.rows.length <= 2 ? 167 : 111) + Math.min(59, Math.log2(row.weight + 1) * 9));
    const filter = [row.specimen ? "sepia(.72)" : "", row.crown ? "drop-shadow(0 0 8px #ffd076ae)" : "",
      row.trips >= 3 ? "drop-shadow(0 0 9px #ccfcff)" : ""].filter(Boolean).join(" ");
    const visual = `<div class="fish" style="left:${x}%;top:${y}%;width:${size}px;height:${size}px">
      <img src="${source}" style="transform:scaleX(${x < 50 ? -1 : 1});filter:${filter || "none"}">
      ${row.crown ? crown : ""}${origin.scale ? `<img class="scale" src="${await asset("@moonscale")}">` : ""}</div>`;
    const tags = [row.specimen && "标本", row.shiny && "异色", row.crown && "王冠", origin.gold && "金纹", origin.scale && "月鳞",
      row.trips >= 3 && "月痕", !row.specimen && EVOLUTION.has(row.fish_id) && `成长 ${row.growth}/${GROWTH_NEEDED}`].filter(Boolean);
    const plate = `<article class="plate"><img src="${source}"><div class="text">
      <h2>${escape(row.nickname || fishName(row.fish_id))}</h2>
      <p>${row.id} · ${row.nickname ? escape(fishName(row.fish_id)) + " · " : ""}${row.weight} kg</p>
      ${tags.length ? `<p class="quality">${tags.join(" · ")}</p>` : ""}</div></article>`;
    return { visual, plate };
  }));
  const decor = await Promise.all(tank.decor.map(async item =>
    `<img class="decoration" style="left:${({ grass: 2, coral: 86, wreck: 43 })[item.id]}%" src="${await asset("@" + item.id)}">`));
  const bubbles = Array.from({ length: 22 }, (_, i) => {
    const r = 3 + (i * 17 % 12);
    const tone = (tank.theme.id === "concert" || tank.concert) && i % 4 === 0;
    return `<span class="${tone ? "glint" : "bubble"}" style="left:${(7 + 43 * i) % 97}%;top:${(13 + i * 31) % 87}%;width:${r}px;height:${r}px">${tone ? "♪" : ""}</span>`;
  }).join("");
  const title = tank.owner ? `<span>${escape(tank.owner)}</span>的水族馆` : escape(panel.title);
  return `<main class="card gallery"><div class="top"><h1>${title}</h1><div class="subtitle">${escape(panel.subtitle)}</div></div>
    <section class="water" style="background-image:url(${bg})">
    ${tank.moon ? '<div class="moon"></div>' : ""}
    ${tank.silhouette ? `<img class="shadow" src="${await asset("tide_leviathan")}">` : ""}
    ${tank.mimic ? `<img class="decoration" style="left:65%;width:85px;height:78px" src="${await asset("monster_mimic")}">` : ""}
    ${bubbles}${decor.join("")}${fish.map(f => f.visual).join("")}</section>
    ${fish.length ? `<section class="plates">${fish.map(f => f.plate).join("")}</section>` :
      '<div class="empty">水草在等第一位住客。</div>'}
    <footer>${escape(panel.footer)}</footer></main>`;
}

export async function buildPanelHtml(panel) {
  const [font, bg] = await Promise.all([getEncounterFontData(), asset("%" + (panel.theme || "pond"))]);
  const markup = panel.tank ? await tankMarkup(panel, bg) : await listMarkup(panel, bg);
  return `<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8"><style>
    @font-face{font-family:Waters;src:url(data:font/ttf;base64,${font}) format('truetype')}
    ${styles}</style></head><body>${markup}</body></html>`;
}

export async function renderPanel(panel) {
  return renderFishingHtml(await buildPanelHtml(panel), {
    width: panel.tank ? 1184 : 1000, height: 2100, scale: 1.5, type: "jpeg", quality: 94,
  });
}
