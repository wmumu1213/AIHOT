// 修改站名、行业词或标记后，在仓库根目录执行 node site/brand/render.mjs。
// 只使用项目已有的字体和依赖，不访问外部服务。网页的可访问标题仍来自 SITE。
import { readFileSync, writeFileSync } from "node:fs";
import opentype from "opentype.js";
import sharp from "sharp";
import { SITE } from "../site.ts";
import { FRAMES, PUPIL } from "./mark.ts";

const save = (file, data) => writeFileSync(new URL(file, import.meta.url), data);
const bytes = readFileSync(new URL("../../assets/og-fonts/noto-sans-sc-700.ttf", import.meta.url));
const font = opentype.parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
const notice = "<!-- Noto Sans SC Bold (SIL OFL 1.1, see assets/og-fonts/LICENSE). -->\n";
const svg = (box, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}">${body}</svg>\n`;
const eye = (accent, ink) => `<path d="${FRAMES}" fill="${accent}"/><circle cx="12" cy="12" r="${PUPIL}" fill="${ink}"/>`;

for (const ch of SITE.name + SITE.subject + "日报周月合订本") {
  if (!font.charToGlyphIndex(ch)) throw new Error(`报头字体缺字：${ch}`);
}
const type = (text, x) => font.getPath(text, x, 90, 232).toPathData(1);
const width = (text) => Math.ceil(font.getAdvanceWidth(text, 232));
const boxes = {};
for (const [key, noun] of Object.entries({ daily: "日报", weekly: "周报", monthly: "月报", archive: "合订本" })) {
  const archive = key === "archive";
  const prefix = archive ? "日报" : SITE.subject;
  const box = `0 -122 ${width(prefix + noun)} 244`;
  const first = `<path id="${archive ? "ink" : "accent"}" d="${type(prefix, 0)}"/>`;
  const second = `<path id="${archive ? "accent" : "ink"}" d="${type(noun, width(prefix))}"/>`;
  save(`nameplates/${key}.svg`, notice + svg(box, first + second));
  boxes[key] = box;
}
save("nameplates/index.json", JSON.stringify(boxes, null, 2) + "\n");

for (const [file, accent, ink] of [["wordmark.svg", "#176b75", "#202a30"], ["wordmark-dark.svg", "#12ccd8", "#e7eceb"]]) {
  const mark = `<g transform="translate(0 -120) scale(10)">${eye(accent, ink)}</g>`;
  const title = `<path fill="${ink}" d="${type(SITE.name, 280)}"/>`;
  save(file, notice + svg(`0 -122 ${280 + width(SITE.name)} 244`, mark + title));
}

const background = "#13191c";
const icon = svg("0 0 32 32", `<rect width="32" height="32" rx="7" fill="${background}"/><g transform="translate(4 4)">${eye("#39e4d4", "#ffd586")}</g>`);
save("logo.svg", icon);
const png = (size) => sharp(Buffer.from(icon), { density: 1152 }).resize(size, size);
save("icon.png", await png(512).png().toBuffer());
save("icon-192.png", await png(192).png().toBuffer());
save("apple-icon.png", await png(180).flatten({ background }).png().toBuffer());

// ICO 可内嵌多张 PNG；图标目录记录各尺寸对应的字节长度与位置。
const sizes = [16, 32, 48];
const header = Buffer.alloc(6 + sizes.length * 16);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(sizes.length, 4);
const images = [];
let offset = header.length;
for (const [i, size] of sizes.entries()) {
  const image = await png(size).png().toBuffer();
  const entry = 6 + i * 16;
  header.set([size, size, 0, 0, 1, 0, 32, 0], entry);
  header.writeUInt32LE(image.length, entry + 8);
  header.writeUInt32LE(offset, entry + 12);
  images.push(image);
  offset += image.length;
}
save("favicon.ico", Buffer.concat([header, ...images]));
