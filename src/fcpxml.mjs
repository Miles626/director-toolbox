import path from "node:path";
import { pathToFileURL } from "node:url";
import { frameRate } from '../public/clip-range.mjs';

function gcd(left, right) {
  let a = Math.abs(Math.trunc(left));
  let b = Math.abs(Math.trunc(right));
  while (b) [a, b] = [b, a % b];
  return a || 1;
}

export function fcpxTime(seconds) {
  const value = Number(seconds);
  if (!Number.isFinite(value) || value <= 0) return "0s";
  const denominator = 1_000_000;
  const numerator = Math.round(value * denominator);
  const divisor = gcd(numerator, denominator);
  return `${numerator / divisor}/${denominator / divisor}s`;
}

export function escapeXml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function frameDuration(fps) {
  const value = Number(fps);
  if (!Number.isFinite(value) || value <= 0) return "1/25s";
  const common = [
    [23.98, "1001/24000s"],
    [24, "1/24s"],
    [25, "1/25s"],
    [29.97, "1001/30000s"],
    [30, "1/30s"],
    [50, "1/50s"],
    [59.94, "1001/60000s"],
    [60, "1/60s"]
  ];
  const match = common.find(([candidate]) => Math.abs(value - candidate) < 0.02);
  return match?.[1] || fcpxTime(1 / value);
}

function clipLabel(item) {
  if (item.browserName) return item.browserName;
  const stem = path.basename(item.asset.name, item.asset.extension || path.extname(item.asset.name));
  return item.startTime > 0 || item.endTime < item.asset.duration
    ? `${stem} · ${item.startTime.toFixed(2)}s–${item.endTime.toFixed(2)}s`
    : stem;
}

function sanitizeItems(items) {
  if (!Array.isArray(items) || !items.length) throw new Error("至少选择一个视频镜头");
  if (items.length > 200) throw new Error("一次最多发送 200 个镜头到 Final Cut Pro");
  return items.map((item) => {
    const asset = item?.asset;
    if (!asset || asset.type !== "video" || !asset.path) throw new Error("所选项目不是可用的视频素材");
    const assetDuration = Number(asset.duration);
    if (!Number.isFinite(assetDuration) || assetDuration <= 0) throw new Error(`无法读取视频时长：${asset.name}`);
    const startTime = Math.min(Math.max(Number(item.startTime) || 0, 0), assetDuration);
    const requestedEnd = Number(item.endTime);
    const endTime = Math.min(Number.isFinite(requestedEnd) ? requestedEnd : assetDuration, assetDuration);
    if (endTime <= startTime) throw new Error(`镜头出点必须晚于入点：${asset.name}`);
    return { ...item, asset, startTime, endTime };
  });
}

function resourceXml(items) {
  const formats = [];
  const assets = [];
  items.forEach((item, index) => {
    const asset = item.asset;
    const formatId = `f${index + 1}`;
    const assetId = `r${index + 1}`;
    const width = Math.max(1, Math.round(Number(asset.width) || 1920));
    const height = Math.max(1, Math.round(Number(asset.height) || 1080));
    formats.push(`    <format id="${formatId}" name="FFVideoFormatRateUndefined" frameDuration="${frameDuration(asset.fps)}" width="${width}" height="${height}"/>`);
    const audio = asset.hasAudio ? ' hasAudio="1" audioSources="1" audioChannels="2" audioRate="48k"' : ' hasAudio="0"';
    assets.push([
      `    <asset id="${assetId}" name="${escapeXml(asset.name)}" start="0s" duration="${fcpxTime(asset.duration)}" hasVideo="1" format="${formatId}"${audio}>`,
      `      <media-rep kind="original-media" src="${escapeXml(pathToFileURL(asset.path).href)}"/>`,
      "    </asset>"
    ].join("\n"));
  });
  return [...formats, ...assets].join("\n");
}

function assetClipXml(item, index, offset = null, query = "") {
  const rate = frameRate(item.asset.fps);
  const frameTime = frames => {
    if (!frames) return '0s';
    const numerator = frames * rate.denominator;
    const divisor = gcd(numerator, rate.numerator);
    return `${numerator / divisor}/${rate.numerator / divisor}s`;
  };
  const start = item.frameSelection ? frameTime(item.frameSelection.startFrame) : fcpxTime(item.startTime);
  const duration = item.frameSelection ? frameTime(item.frameSelection.endFrame - item.frameSelection.startFrame) : fcpxTime(item.endTime - item.startTime);
  const attrs = [
    `ref="r${index + 1}"`,
    `name="${escapeXml(clipLabel(item))}"`,
    `start="${start}"`,
    `duration="${duration}"`,
    `format="f${index + 1}"`
  ];
  if (offset != null) attrs.splice(2, 0, `offset="${fcpxTime(offset)}"`);
  const keyword = String(query || item.query || "").trim();
  if (!keyword && !item.favoriteRange) return `        <asset-clip ${attrs.join(" ")}/>`;
  return [
    `        <asset-clip ${attrs.join(" ")}>`,
    ...(item.favoriteRange ? [`          <rating start="${start}" duration="${duration}" value="favorite"/>`] : []),
    ...(keyword ? [`          <keyword start="${start}" duration="${duration}" value="${escapeXml(keyword)}"/>`] : []),
    "        </asset-clip>"
  ].join("\n");
}

export function buildFinalCutXml({ items, query = "", eventName = "导演工具箱选片", projectName = "导演工具箱选片", mode = "event", libraryPath = null }) {
  if (libraryPath && (!path.isAbsolute(libraryPath) || !/\.fcpbundle$/i.test(libraryPath))) throw new Error("目标资源库路径无效");
  const clips = sanitizeItems(items);
  if (!["event", "project"].includes(mode)) throw new Error("不支持的 Final Cut 发送方式");
  const body = [];
  if (mode === "project") {
    let offset = 0;
    const timelineClips = clips.map((item, index) => {
      const xml = assetClipXml(item, index, offset, query);
      offset += item.endTime - item.startTime;
      return xml;
    });
    body.push(
      `    <event name="${escapeXml(eventName)}">`,
      `      <project name="${escapeXml(projectName)}">`,
      `        <sequence format="f1" duration="${fcpxTime(offset)}" tcStart="0s" tcFormat="NDF" audioLayout="stereo" audioRate="48k">`,
      "          <spine>",
      ...timelineClips.map((line) => line.replace(/^ {8}/gm, "            ")),
      "          </spine>",
      "        </sequence>",
      "      </project>",
      "    </event>"
    );
  } else {
    body.push(
      `    <event name="${escapeXml(eventName)}">`,
      ...clips.map((item, index) => assetClipXml(item, index, null, query)),
      "    </event>"
    );
  }
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    "<!DOCTYPE fcpxml>",
    '<fcpxml version="1.10">',
    '  <import-options>',
    '    <option key="copy assets" value="0"/>',
    ...(libraryPath ? [`    <option key="library location" value="${escapeXml(pathToFileURL(libraryPath).href)}"/>`] : []),
    '  </import-options>',
    "  <resources>",
    resourceXml(clips),
    "  </resources>",
    "  <library>",
    ...body,
    "  </library>",
    "</fcpxml>",
    ""
  ].join("\n");
}

export function finalCutExportFilename(now = new Date()) {
  const stamp = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  return `导演工具箱选片-${stamp}.fcpxml`;
}
