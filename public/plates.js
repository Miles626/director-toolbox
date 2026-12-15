// Each shortcut has one silhouette at two sizes. All artwork is local.
const glyphs = {
  copywriting: '<path d="M12 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-7M9 12l9-9a2.12 2.12 0 0 1 3 3l-9 9-4 1zM16 5l3 3"/>',
  visual: '<rect x="2" y="5" width="14" height="14" rx="3"/><path d="m16 10 6-4v12l-6-4M6 9h3"/>',
  replication: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M6 4v16M18 4v16M2 9h4m-4 6h4m12-6h4m-4 6h4M10 9l4 3-4 3z"/>',
  storyboard: '<path d="M3 10h18v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 10l-1-4 18-4 1 4zM7 5l3 3m3-4 3 3M3 14h18M9 14v7"/>',
  media: '<circle cx="10" cy="10" r="7"/><path d="m15 15 6 6M7 10a3 3 0 0 1 3-3"/>',
  music: '<path d="M9 17V6l12-3v12M9 10l12-3"/><ellipse cx="5.5" cy="17.5" rx="3.5" ry="2.75"/><ellipse cx="17.5" cy="15" rx="3.5" ry="2.75"/>',
  subtitles: '<rect x="2" y="4" width="20" height="16" rx="3"/><path d="M6 12h3m3 0h6M6 16h7m3 0h2"/>',
  qwen: '<rect x="8" y="2" width="8" height="13" rx="4"/><path d="M5 11a7 7 0 0 0 14 0m-7 7v4m-4 0h8"/>',
  tts: '<path d="M3 15v-3a9 9 0 0 1 18 0v3"/><rect x="3" y="12" width="5" height="9" rx="2"/><rect x="16" y="12" width="5" height="9" rx="2"/>'
};

export function deskGlyph(id) {
  return `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${glyphs[id] || glyphs.visual}</svg>`;
}

const tiles = {
  copywriting: ['#ffce5a','#ed7821',`
    <g transform="rotate(-9 46 50)">
      <rect x="21" y="16" width="49" height="68" rx="6" fill="#a25013" opacity=".35"/>
      <rect x="21" y="14" width="49" height="67" rx="6" fill="url(#paper)"/>
      <path d="M31 29h18M31 39h29M31 48h23M31 57h14" stroke="#c7ad86" stroke-width="3.4" stroke-linecap="round"/>
    </g>
    <g transform="rotate(36 64 54)">
      <path d="M57 31h14v41l-7 14-7-14z" fill="#b46616" opacity=".26" transform="translate(0 3)"/>
      <path d="M57 69h14l-7 16z" fill="#ffd49b"/><path d="M61 78h6l-3 7z" fill="#343042"/>
      <rect x="57" y="20" width="14" height="50" rx="2" fill="#282838"/><path d="M60 26h4v44h-4z" fill="#52546a"/>
      <path d="M57 29v-5a7 7 0 0 1 14 0v5" fill="#ff6044"/><path d="M57 28h14v5H57z" fill="#fff8e3"/>
    </g>`],
  visual: ['#52bdff','#1951de',`
    <path d="m60 47 20-13q5-3 5 4v29q0 7-5 4L60 58" fill="#124397"/>
    <path d="m60 44 20-13q5-3 5 4v29q0 7-5 4L60 55" fill="url(#paper)"/>
    <rect x="13" y="30" width="53" height="46" rx="11" fill="#1748ab"/>
    <rect x="13" y="27" width="53" height="46" rx="11" fill="url(#paper)"/>
    <circle cx="39" cy="50" r="16" fill="#a5bfe2"/><circle cx="39" cy="50" r="14" fill="url(#ink)"/>
    <circle cx="39" cy="50" r="9" fill="#355ecc"/><circle cx="39" cy="50" r="6" fill="#172454"/>
    <circle cx="35" cy="46" r="3.6" fill="#97e8ff"/><circle cx="58" cy="35" r="2.9" fill="#fc634d"/>`],
  replication: ['#b393ff','#6032cf',`
    <g transform="rotate(9 50 50)">
      <rect x="24" y="18" width="59" height="54" rx="6" fill="#3e208a"/><rect x="24" y="16" width="59" height="54" rx="6" fill="#d6c1ff"/>
    </g>
    <g transform="rotate(-9 46 57)">
      <rect x="14" y="31" width="65" height="51" rx="6" fill="#3f2191"/>
      <rect x="14" y="28" width="65" height="51" rx="6" fill="url(#ink)"/>
      <path d="M19 35h57M19 72h57" stroke="#d8caff" stroke-width="5" stroke-dasharray="7 5"/>
      <rect x="20" y="41" width="53" height="25" rx="3" fill="#9565f0"/>
      <path d="M41 46v15l13-7.5z" stroke="#fff" stroke-linejoin="round" stroke-width="3" fill="#fff"/>
    </g>`],
  storyboard: ['#56dfb9','#008874',`
    <rect x="17" y="39" width="66" height="44" rx="6" fill="#076a5b"/>
    <rect x="17" y="38" width="66" height="42" rx="6" fill="url(#paper)"/>
    <path d="M17 39h66v12H17z" fill="#202b3c"/><path d="M24 39h10l9 12H33zm21 0h10l9 12H54zm21 0h10l7 9v3h-8z" fill="white"/>
    <g transform="rotate(-16 17 39)">
      <rect x="17" y="26" width="66" height="13" rx="3" fill="#202b3c"/>
      <path d="M34 26h10l-10 13H24zm21 0h10L55 39H45zm21 0h7v4l-7 9H66z" fill="#fff"/>
    </g>
    <path d="M26 61h48m-48 9h48m-27-8v7" fill="none" stroke="#73a29e" stroke-width="3" stroke-linecap="round"/>`],
  media: ['#5fddec','#0080a6',`
    <g transform="rotate(-7 45 46)">
      <path d="M12 30q0-6 6-6h17l8 7h25q6 0 6 6v32H12z" fill="#056281"/>
      <rect x="17" y="34" width="52" height="27" rx="4" fill="#fff"/>
      <rect x="12" y="40" width="62" height="34" rx="6" fill="#a9effb"/>
    </g>
    <path d="M60 59l20 20" stroke="#15394a" stroke-width="12" stroke-linecap="round"/>
    <path d="M63 59l18 18" stroke="#426276" stroke-width="4" stroke-linecap="round"/>
    <circle cx="51" cy="50" r="23" fill="#0a799d"/><circle cx="51" cy="48" r="19.5" fill="#16425e" stroke="url(#paper)" stroke-width="6"/>
    <path d="M39 47q2-9 11-10" stroke="#84e9ff" fill="none" stroke-width="4" stroke-linecap="round"/>`],
  music: ['#ff8182','#dd1e5d',`
    <circle cx="46" cy="53" r="35" fill="#aa183a"/><circle cx="46" cy="50" r="35" fill="url(#ink)"/>
    <g stroke="#71758e" stroke-opacity=".58" fill="none" stroke-width="1.3"><circle cx="46" cy="50" r="29"/><circle cx="46" cy="50" r="24"/><circle cx="46" cy="50" r="19"/></g>
    <path d="m46 50-29-16q7-12 20-16zm0 0 29 16q-7 12-20 16z" fill="#ffffff" opacity=".17"/>
    <circle cx="46" cy="50" r="13" fill="#ff6475"/><circle cx="46" cy="50" r="4" fill="#ffeff0"/>
    <path d="M81 28 76 59 62 72" fill="none" stroke="#95194a" stroke-width="7" stroke-linejoin="round"/>
    <path d="M81 25 76 56 62 69" fill="none" stroke="#fff4ea" stroke-width="5" stroke-linejoin="round"/>
    <circle cx="81" cy="24" r="7" fill="#fff4ea"/><path d="m66 65-9 9" stroke="#fff4ea" stroke-width="10" stroke-linecap="round"/>`],
  subtitles: ['#66748e','#212938',`
    <rect x="12" y="23" width="76" height="56" rx="10" fill="#0e1522"/>
    <rect x="12" y="20" width="76" height="56" rx="10" fill="url(#paper)"/>
    <rect x="17" y="25" width="66" height="46" rx="6" fill="url(#ink)"/>
    <path d="M25 35h7m4 0h3m4 0h2" stroke="#919bb4" stroke-width="3" stroke-linecap="round"/>
    <path d="M26 51h12m9 0h27" stroke="#fff" stroke-width="5" stroke-linecap="round"/>
    <path d="M26 61h29m9 0h10" stroke="#ffcc4b" stroke-width="5" stroke-linecap="round"/>`],
  qwen: ['#788bf9','#3e38b8',`
    <path d="M25 45a25 25 0 0 0 50 0M50 70v13M36 83h28" stroke="#29258f" fill="none" stroke-width="7" stroke-linecap="round"/>
    <path d="M25 42a25 25 0 0 0 50 0M50 67v13M36 80h28" stroke="url(#paper)" fill="none" stroke-width="6" stroke-linecap="round"/>
    <rect x="34" y="13" width="32" height="46" rx="16" fill="url(#paper)"/>
    <path d="M34 28h9m-9 8h9m-9 8h9m14-16h9m-9 8h9m-9 8h9" stroke="#5558c2" stroke-width="3.6" stroke-linecap="round"/>
    <circle cx="50" cy="51" r="2.7" fill="#4440aa"/>`],
  tts: ['#ff9959','#d84323',`
    <path d="M19 62V48a31 31 0 0 1 62 0v14" stroke="#b94323" stroke-width="10" fill="none"/>
    <path d="M19 59V45a31 31 0 0 1 62 0v14" stroke="url(#paper)" stroke-width="9" fill="none"/>
    <g fill="url(#ink)"><rect x="11" y="48" width="22" height="30" rx="11"/><rect x="67" y="48" width="22" height="30" rx="11"/></g>
    <g fill="url(#paper)"><rect x="23" y="44" width="11" height="38" rx="5.5"/><rect x="66" y="44" width="11" height="38" rx="5.5"/></g>
    <path d="M41 57v9m6-17v24m6-20v16m6-12v8" stroke="#fff7dd" stroke-width="3.3" stroke-linecap="round"/>`]
};

export function plate(id) {
  const key = Object.hasOwn(tiles,id) ? id : 'visual';
  const [top, bottom, art] = tiles[key];
  const gradient = (name, a, b) => `<linearGradient id="tile-${key}-${name}" x2=".35" y2="1"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`;
  return `<svg viewBox="0 0 100 100" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
    <defs>${gradient('base',top,bottom)}${gradient('paper','#ffffff','#e0e9f4')}${gradient('ink','#40445a','#10121e')}</defs>
    <rect x="1" y="1" width="98" height="98" rx="23" fill="url(#tile-${key}-base)"/>
    <rect x="2" y="2" width="96" height="96" rx="22" stroke="#fff" stroke-opacity=".20" stroke-width="2" fill="none"/>
    ${art.replaceAll('url(#','url(#tile-'+key+'-')}
  </svg>`;
}
