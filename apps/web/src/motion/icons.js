const rewind = '<path d="M4 4v5h5M4.3 8.4a9 9 0 1 1-.85 7.9"/>';
const icons = {
  chevron:'<path d="m9 5 7 7-7 7"/>',
  folder:'<path d="M3 7V5a1 1 0 0 1 1-1h6l2 3h8a1 1 0 0 1 1 1v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 10h18"/>',
  sliders:'<path d="M3 7h4m5 0h9M3 17h9m5 0h4"/><circle cx="9.5" cy="7" r="2.5"/><circle cx="14.5" cy="17" r="2.5"/>',
  save:'<path d="M4 3h12l5 5v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM8 3v6h8V4M7 21v-8h10v8"/>',
  share:'<circle cx="6" cy="12" r="3"/><circle cx="18" cy="5" r="3"/><circle cx="18" cy="19" r="3"/><path d="m9 10 6-3m-6 7 6 3"/>',
  lock:'<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 1 1 8 0v3m-4 5v2"/>',
  code:'<path d="m7 7-5 5 5 5m10 0 5-5-5-5M14 4l-4 16"/>',
  download:'<path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3M12 3v12m-5-5 5 5 5-5"/>',
  target:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><path d="M12 12h.01"/>',
  search:'<circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/>',
  sound:'<path d="M2 12v1m4-6v10m4-14v18m4-15v12m4-9v6m4-4v2"/>',
  link:'<path d="m9 15 6-6m-4-2 3-3a4.3 4.3 0 0 1 6 6l-3 3m-4 4-3 3a4.3 4.3 0 0 1-6-6l3-3"/>',
  piano:
    '<rect x="2" y="4.5" width="20" height="15" rx="2.5"/><path d="M9 13v6m6-6v6"/><path stroke-width="3" d="M8.8 5v7m6.4-7v7"/>',
  books: '<path d="M3 4v16M7.5 4v16M12 7v13M15.5 4l5 15.5"/>',
  chart: '<path stroke-width="2.3" d="M4 20v-6M10 20V9m6 11V4m5 16v-9"/>',
  plus: '<path d="M5 12h14M12 5v14"/>',
  settings:
    '<path d="M9.3 3.7 10 2h4l.75 1.95 1.9 1.1 2.1-.3 2 3.48-1.32 1.68v3.98l1.32 1.68-2 3.48-2.1-.3-1.9 1.1L14 22h-4l-.76-2.15-1.9-1.1-2.1.3-2-3.48 1.32-1.68V9.91L3.24 8.23l2-3.48 2.1.3 1.9-1.1Z"/><circle cx="12" cy="12" r="3.45"/>',
  hand: '<path d="M7 12V5.4a1.65 1.65 0 0 1 3.3 0v5M10.3 9V3.6a1.65 1.65 0 0 1 3.3 0v6.8M13.6 9V5a1.65 1.65 0 0 1 3.3 0v6.4m0-2.6a1.65 1.65 0 0 1 3.3 0v5.6c0 4.4-2.75 7.4-7.1 7.4-2.8 0-4.5-.8-6.35-3.25L2.6 12.6c-1.18-1.93 1.1-3.5 2.6-2.08L7 12.3v1.2"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  gauge:
    '<path d="M3.5 18a10 10 0 1 1 17 0H3.5ZM12 14l5-6M5.5 13h.2m1.7-4.5.2.2M12 7v.3m6.2 5.7h.3"/><circle cx="12" cy="14" r="1" fill="currentColor"/>',
  metro: '<path d="M11 3H9.5L4 21h16l-3-10M14 3h-3m5 4-2-4M6 17h12m-7 0L20 4m-4.2 3.2 3 2.1"/>',
  start:
    '<path stroke="none" fill="currentColor" d="M5 5.25a1.35 1.35 0 0 1 2.7 0v13.5a1.35 1.35 0 0 1-2.7 0zm3.8 7.84a1.34 1.34 0 0 1 0-2.18l9.1-6.45c.9-.65 2.1-.01 2.1 1.09v12.9c0 1.1-1.2 1.74-2.1 1.09z"/>',
  back: rewind,
  forward: '<g transform="translate(24,0) scale(-1,1)">' + rewind + "</g>",
  play: '<path d="M6 4.9c0-1.86 1.64-2.7 3.22-1.8l11.14 7.1c1.45.94 1.45 2.66 0 3.6L9.22 20.9c-1.58.9-3.22.06-3.22-1.8Z" fill="currentColor" stroke="none"/>',
  pause:
    '<g fill="currentColor" stroke="none"><rect x="5" y="3.5" width="5.1" height="17" rx="1.65"/><rect x="13.9" y="3.5" width="5.1" height="17" rx="1.65"/></g>',
  repeat:
    '<path d="m16 2 3.8 3.8L16 9.6M3 11v-.7c0-2.5 1.65-4.5 4.75-4.5H19M8 22l-3.8-3.8L8 14.4M21 13v.7c0 2.5-1.65 4.5-4.75 4.5H5"/>',
  learn: '<path d="m2 9 10-5 10 5-10 5ZM6 11v5.5q6 6 12 0V11m4-2v7"/>',
  loud: '<path d="M3 9h4l5-4.5v15L7 15H3ZM16 8.5a5 5 0 0 1 0 7m3-10a9.2 9.2 0 0 1 0 13"/>',
  mute: '<path d="M3 9h4l5-4.5v15L7 15H3ZM16 10l5 5m0-5-5 5"/>',
  expand: '<path d="M8.5 3.5h-5v5m12-5h5v5m0 7v5h-5m-7 0h-5v-5"/>',
  reduce: '<path d="M3.5 8.5h5v-5m7 0v5h5m-5 12v-5h5m-12 5v-5h-5"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
  upload: '<path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3m-8 0V3m-5 5 5-5 5 5"/>',
  midi: '<circle cx="12" cy="12" r="9.5"/><path stroke-width="2.6" d="M6.5 12v.1m11-.1v.1M8 8v.1m8-.1v.1M12 6.5v.1M12 17v1"/>',
  mic: '<rect x="8.5" y="2.5" width="7" height="12" rx="3.5"/><path d="M5 11.5a7 7 0 0 0 14 0M12 18.5v3m-3.5 0h7"/>',
  music:
    '<path d="M9 17V6l12-3v11M9 10l12-3"/><ellipse cx="6" cy="17.5" rx="3" ry="2.5"/><ellipse cx="18" cy="14.5" rx="3" ry="2.5"/>',
};
export function icon(name) {
  let shape = icons[name];
  if (["forward", "back"].includes(name)) {
    shape +=
      '<path stroke-width="1.45" d="M14.3 9.5h-3.8l-.3 3.15c3.8-1.4 5.35 1.86 3.42 3.47-.86.72-2.85.78-3.82-.3"/>';
  }
  return (
    '<svg aria-hidden="true" viewBox="0 0 24 24" stroke-width="1.75" stroke="currentColor" fill="none" stroke-linecap="round" stroke-linejoin="round">' +
    shape +
    "</svg>"
  );
}
