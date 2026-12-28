'use strict';
/* Original flat illustrations for Clean Hands-Down (no outside artwork). */
const ART = (() => {
  const Y = '#ffcf33', B = '#1f4fd1', N = '#0d1f45', G = '#2fae6b', R = '#e0553b', P = '#f6a5c0', W = '#ffffff', T = '#7fd3e6';
  const svg = (body, vb = '0 0 64 64') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" aria-hidden="true" focusable="false">${body}</svg>`;
  const kinds = {
    book: svg(`<path d="M8 14c8-3 16-3 24 2v36c-8-5-16-5-24-2z" fill="${B}"/><path d="M56 14c-8-3-16-3-24 2v36c8-5 16-5 24-2z" fill="${T}"/><path d="M32 16v36" stroke="${N}" stroke-width="2"/><circle cx="20" cy="28" r="5" fill="${Y}"/><path d="M38 26h12M38 32h12M38 38h9" stroke="${N}" stroke-width="2.5" stroke-linecap="round"/>`),
    toy: svg(`<rect x="8" y="34" width="20" height="20" rx="3" fill="${R}"/><rect x="34" y="34" width="20" height="20" rx="3" fill="${B}"/><rect x="21" y="12" width="20" height="20" rx="3" fill="${Y}"/><text x="18" y="49" font-family="Arial,sans-serif" font-weight="900" font-size="13" fill="${W}" text-anchor="middle">A</text><text x="44" y="49" font-family="Arial,sans-serif" font-weight="900" font-size="13" fill="${W}" text-anchor="middle">B</text><text x="31" y="27" font-family="Arial,sans-serif" font-weight="900" font-size="13" fill="${N}" text-anchor="middle">C</text>`),
    clothing: svg(`<path d="M22 10l-14 8 5 11 6-3v28h26V26l6 3 5-11-14-8c-2 5-6 7-10 7s-8-2-10-7z" fill="${G}"/><path d="M22 10c2 5 6 7 10 7s8-2 10-7" fill="none" stroke="${N}" stroke-width="2"/><circle cx="32" cy="34" r="2.2" fill="${W}"/><circle cx="32" cy="42" r="2.2" fill="${W}"/>`),
    baby: svg(`<rect x="14" y="16" width="34" height="20" rx="10" fill="${P}"/><path d="M12 36h40" stroke="${N}" stroke-width="3" stroke-linecap="round"/><path d="M48 26c4-10 10-12 10-12" stroke="${N}" stroke-width="3" fill="none" stroke-linecap="round"/><circle cx="20" cy="48" r="6" fill="${N}"/><circle cx="44" cy="48" r="6" fill="${N}"/><circle cx="20" cy="48" r="2" fill="${Y}"/><circle cx="44" cy="48" r="2" fill="${Y}"/><path d="M20 36l4 8M44 36l-4 8" stroke="${N}" stroke-width="3"/>`),
    home: svg(`<path d="M10 30L32 12l22 18" fill="none" stroke="${N}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/><path d="M16 28v24h32V28L32 16z" fill="${Y}"/><rect x="27" y="38" width="10" height="14" rx="2" fill="${B}"/><rect x="20" y="31" width="7" height="7" rx="1" fill="${W}"/><rect x="37" y="31" width="7" height="7" rx="1" fill="${W}"/>`),
    parts: svg(`<path d="M12 14h16v6a4 4 0 108 0v-6h16v16h-6a4 4 0 100 8h6v16H36v-6a4 4 0 10-8 0v6H12V38h6a4 4 0 100-8h-6z" fill="${T}" stroke="${N}" stroke-width="2"/><path d="M40 44l12 12" stroke="${R}" stroke-width="4" stroke-linecap="round"/><circle cx="36" cy="40" r="7" fill="none" stroke="${R}" stroke-width="4"/>`),
    other: svg(`<rect x="10" y="24" width="44" height="30" rx="4" fill="${B}"/><rect x="8" y="18" width="48" height="10" rx="3" fill="${T}"/><path d="M32 18v36" stroke="${Y}" stroke-width="6"/><path d="M32 18c-6-10-16-8-12-2 2 3 8 2 12 2zM32 18c6-10 16-8 12-2-2 3-8 2-12 2z" fill="${R}"/>`)
  };
  const sparkle = (x, y, s, c) => `<path d="M${x} ${y - s}l${s * .3} ${s * .7} ${s * .7} ${s * .3}-${s * .7} ${s * .3}-${s * .3} ${s * .7}-${s * .3}-${s * .7}-${s * .7}-${s * .3} ${s * .7}-${s * .3}z" fill="${c}"/>`;
  const logo = svg(`<path d="M22 12l-13 7 5 10 5-2v25h26V27l5 2 5-10-13-7c-2 4-6 6-10 6s-8-2-10-6z" fill="${Y}" stroke="${N}" stroke-width="2.5" stroke-linejoin="round"/>${sparkle(50, 44, 9, W)}${sparkle(12, 46, 6, W)}`);
  // Wide welcome scene: a clothesline of clean kids' things, bubbles and sparkles
  const hero = svg(`
    <rect width="640" height="220" rx="24" fill="#e8efff"/>
    <circle cx="560" cy="52" r="30" fill="${Y}"/>
    <path d="M0 190 Q160 160 320 186 T640 178 V220 H0z" fill="#cfe9d9"/>
    <path d="M40 46 Q320 110 600 46" fill="none" stroke="${N}" stroke-width="3"/>
    <g transform="translate(92 62) rotate(6)"><path d="M0 0l-22 12 8 16 9-4v40h42V24l9 4 8-16L32 0c-3 7-9 10-16 10S3 7 0 0z" fill="${G}"/><circle cx="16" cy="34" r="3" fill="${W}"/><circle cx="16" cy="46" r="3" fill="${W}"/></g>
    <g transform="translate(206 84) rotate(3)"><rect x="0" y="0" width="54" height="44" rx="6" fill="${P}"/><path d="M0 14h54" stroke="${W}" stroke-width="4"/><path d="M8 44v18h14V44M32 44v18h14V44" fill="${P}"/></g>
    <g transform="translate(318 92)"><rect x="0" y="0" width="38" height="38" rx="5" fill="${R}"/><text x="19" y="27" font-family="Arial,sans-serif" font-weight="900" font-size="22" fill="${W}" text-anchor="middle">A</text></g>
    <g transform="translate(372 86) rotate(-4)"><path d="M0 4c12-4 24-4 36 3v50c-12-7-24-7-36-3z" fill="${B}"/><path d="M72 4c-12-4-24-4-36 3v50c12-7 24-7 36-3z" fill="${T}"/><circle cx="17" cy="24" r="7" fill="${Y}"/></g>
    <g transform="translate(488 66) rotate(-6)"><circle cx="20" cy="16" r="16" fill="#c98a4b"/><circle cx="7" cy="4" r="7" fill="#c98a4b"/><circle cx="33" cy="4" r="7" fill="#c98a4b"/><circle cx="14" cy="14" r="2.5" fill="${N}"/><circle cx="26" cy="14" r="2.5" fill="${N}"/><ellipse cx="20" cy="22" rx="5" ry="3.5" fill="#f2d2ad"/><rect x="4" y="30" width="32" height="34" rx="14" fill="#c98a4b"/></g>
    ${[[110, 60], [230, 82], [337, 92], [408, 86], [508, 64]].map(([x, y]) => `<rect x="${x - 4}" y="${y - 12}" width="8" height="16" rx="2" fill="${Y}" stroke="${N}" stroke-width="1.5"/>`).join('')}
    <g fill="none" stroke="${B}" stroke-width="3" opacity=".55"><circle cx="160" cy="160" r="12"/><circle cx="186" cy="146" r="7"/><circle cx="452" cy="166" r="10"/><circle cx="474" cy="150" r="5"/></g>
    ${sparkle(62, 150, 10, Y)}${sparkle(286, 156, 8, B)}${sparkle(600, 132, 11, Y)}${sparkle(560, 170, 6, G)}`, '0 0 640 220');
  const empty = svg(`<rect x="34" y="60" width="132" height="84" rx="10" fill="#e8efff" stroke="${N}" stroke-width="3"/><path d="M34 84h132" stroke="${N}" stroke-width="3"/><path d="M60 60l14-24h52l14 24" fill="${Y}" stroke="${N}" stroke-width="3" stroke-linejoin="round"/>${sparkle(100, 112, 14, B)}${sparkle(150, 40, 9, Y)}${sparkle(44, 36, 7, G)}`, '0 0 200 160');
  const clean = svg(`<path d="M18 30h20l4 10v16a4 4 0 01-4 4H18a4 4 0 01-4-4V40z" fill="${T}" stroke="${N}" stroke-width="2.5"/><rect x="22" y="20" width="12" height="10" fill="${B}"/><path d="M34 22h10l4 4" stroke="${N}" stroke-width="2.5" fill="none" stroke-linecap="round"/><g fill="none" stroke="${B}" stroke-width="2"><circle cx="50" cy="34" r="4"/><circle cx="56" cy="24" r="2.5"/><circle cx="46" cy="16" r="3"/></g>${sparkle(54, 48, 7, Y)}`);
  const shield = svg(`<path d="M32 6l22 8v16c0 14-10 24-22 28C20 54 10 44 10 30V14z" fill="${G}"/><path d="M22 32l7 7 13-15" fill="none" stroke="${W}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>`);
  return {kinds, logo, hero, empty, clean, shield};
})();
