/**
 * The countdown's page for the panel: one self-contained HTML file (VNNOX
 * downloads it once and plays it offline), exactly the size of the widget's
 * value area, on the card's own colour, with the card's font embedded.
 *
 * Its little script mirrors countdownValue() in widgets.ts.
 */
import type { WidgetLayer } from "./types";
import { countdownCells, fitSize, wallToInstant, widgetLayout } from "./widgets";

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

const COLOR = /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\))$/i;
const safeColor = (c: string, fallback: string) => (COLOR.test(c.trim()) ? c.trim() : fallback);

export function countdownHtml(l: WidgetLayer, timeZone: string, fontBase64: string | null): string | null {
  const at = l.target ? wallToInstant(l.target, timeZone) : null;
  if (!at) return null;
  const { value } = widgetLayout(l);
  const W = Math.max(1, Math.round(value.w));
  const H = Math.max(1, Math.round(value.h));
  const local = { x: 0, y: 0, w: W, h: H };
  const dhm = l.units === "dhm";
  const cells = countdownCells(local, dhm ? 3 : 1);
  const numSize = Math.round(fitSize(cells[0].num, dhm ? 2 : 3, 0.92));
  const unitSize = Math.round(fitSize(cells[0].unit, dhm ? 5 : 12, 0.62));
  const textSize = Math.round(fitSize(local, Math.max(6, (l.done ?? "").length), 0.7));
  const plate = safeColor(l.plate, "#000000");
  const ink = safeColor(l.valueColor, "#FFFFFF");
  const label = safeColor(l.labelColor, "#CCCCCC");
  const weight = Math.round(Math.min(900, Math.max(100, l.weight)));
  const face = fontBase64
    ? `@font-face{font-family:"W";src:url(data:font/woff2;base64,${fontBase64}) format("woff2");font-weight:100 900;}`
    : "";
  const cellHtml = cells
    .map(
      (c, i) =>
        `<div class="c" style="left:${c.num.x.toFixed(1)}px;width:${c.num.w.toFixed(1)}px"><div class="n" id="n${i}" style="height:${c.num.h.toFixed(1)}px;line-height:${c.num.h.toFixed(1)}px"></div><div class="u" id="u${i}" style="height:${c.unit.h.toFixed(1)}px;line-height:${c.unit.h.toFixed(1)}px"></div></div>`,
    )
    .join("");
  const cfg = JSON.stringify({ at: at.getTime(), tz: timeZone, dhm, done: (l.done ?? "").trim() || "Happening now" });
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=${W},height=${H}"><title>${esc(l.label || "Countdown")}</title><style>${face}
html,body{margin:0;padding:0;width:${W}px;height:${H}px;overflow:hidden;background:${plate};}
body{position:relative;font-family:"W",Georgia,serif;font-weight:${weight};color:${ink};-webkit-font-smoothing:antialiased;}
.c{position:absolute;top:0;height:${H}px;text-align:center;}
.n{font-size:${numSize}px;white-space:nowrap;}
.u{font:700 ${unitSize}px/1 Roboto,Arial,sans-serif;letter-spacing:.18em;text-transform:uppercase;color:${label};white-space:nowrap;}
#t{position:absolute;inset:0;display:none;align-items:center;justify-content:center;text-align:center;font-size:${textSize}px;white-space:nowrap;}
</style></head><body>${cellHtml}<div id="t"></div><script>
var C=${cfg.replace(/</g, "\\u003c")};
function ymd(t){try{var p=new Intl.DateTimeFormat("en-US",{timeZone:C.tz,year:"numeric",month:"numeric",day:"numeric"}).formatToParts(new Date(t));var g=function(k){for(var i=0;i<p.length;i++)if(p[i].type===k)return +p[i].value;return 0};return Date.UTC(g("year"),g("month")-1,g("day"));}catch(e){var d=new Date(t);return Date.UTC(d.getFullYear(),d.getMonth(),d.getDate());}}
function pad(n){return n<10?"0"+n:""+n}
function show(cells,text){var t=document.getElementById("t");if(text){t.textContent=text;t.style.display="flex";}else{t.style.display="none";}
for(var i=0;i<${cells.length};i++){var n=document.getElementById("n"+i),u=document.getElementById("u"+i);n.textContent=cells?cells[i][0]:"";u.textContent=cells?cells[i][1]:"";}}
function tick(){var now=Date.now(),ms=C.at-now;
if(ms<=0){show(null,C.done);return;}
if(C.dhm){var m=Math.floor(ms/60000),d=Math.floor(m/1440),h=Math.floor((m%1440)/60);show([[""+d,d===1?"day":"days"],[pad(h),"hrs"],[pad(m%60),"min"]]);return;}
var days=Math.round((ymd(C.at)-ymd(now))/86400000);
if(days<=0){show(null,"Today");return;}
show([[""+days,days===1?"day to go":"days to go"]]);}
tick();setInterval(tick,1000);
</script></body></html>`;
}
