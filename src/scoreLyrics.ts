const LYRIC_PADDING = '\u00a0\u00a0';
export const CHINESE_LYRIC_FONT = '"Songti SC", "Noto Serif CJK SC", "Source Han Serif SC", SimSun, serif';
export const CHINESE_LYRIC_OPTIONS = {lyricSize: 4, lyricWordSpace: 2.5, lyricHeightFactor: 1.35, lyricTopMinMargin: 4, spacingStaff: 16, spacingSystem: 8};
export const hasChineseText = (text: string) => /\p{Script=Han}/u.test(text);
export const cleanLyricPadding = (text: string) => text.replace(/\u00a0+$/u, '');
export const paddedLyricText = (text: string) => cleanLyricPadding(text) + LYRIC_PADDING;
export const centeredLyricX = (x: number, box: {x: number; width: number}, noteCenter: number) => x + noteCenter - box.x - box.width / 2;

type LyricRow = {system: number; musicTop: number; musicBottom: number; lyricTop?: number; lyricBottom?: number; fontHeight: number};

/** Move a whole lyric block together; ask the engraver for more room below it. */
export function planLyricClearance(rows: LyricRow[]) {
  const shifts = rows.map(row => row.lyricTop === undefined ? 0 : Math.max(0, row.musicBottom + row.fontHeight * .5 - row.lyricTop));
  let extraStaff = 0, extraSystem = 0;
  rows.forEach((row, i) => {
    const next = rows[i + 1];
    if (!next || row.lyricBottom === undefined) return;
    const missing = row.lyricBottom + shifts[i] + row.fontHeight * .5 - next.musicTop;
    if (missing <= 0) return;
    const units = Math.ceil(missing * CHINESE_LYRIC_OPTIONS.lyricSize / Math.max(1, row.fontHeight)) + 2;
    if (row.system === next.system) extraStaff = Math.max(extraStaff, units);
    else extraSystem = Math.max(extraSystem, units);
  });
  return {shifts, extraStaff, extraSystem};
}

function spaceChineseLyrics(root: SVGSVGElement, lyrics: Set<SVGTextElement>) {
  const matrix = root.getScreenCTM(), inverse = matrix?.inverse();
  if (!matrix || !inverse) return {extraStaff: 0, extraSystem: 0, bottom: 0};
  const bounds = (element: SVGGraphicsElement) => {
    const transform = element.getScreenCTM();
    if (!transform) return undefined;
    const box = element.getBBox(), relative = inverse.multiply(transform);
    if (!box.width && !box.height) return undefined;
    const points = [new DOMPoint(box.x, box.y), new DOMPoint(box.x + box.width, box.y),
      new DOMPoint(box.x, box.y + box.height), new DOMPoint(box.x + box.width, box.y + box.height)].map(point => point.matrixTransform(relative));
    return {top: Math.min(...points.map(point => point.y)), bottom: Math.max(...points.map(point => point.y))};
  };
  type StaffRow = LyricRow & {lineTop: number; lineBottom: number; texts: SVGTextElement[]};
  const rows: StaffRow[] = [];
  for (const [systemIndex, system] of [...root.querySelectorAll<SVGGElement>('g.system')].entries()) {
    const grouped = new Map<string, StaffRow>();
    for (const staff of system.querySelectorAll<SVGGElement>('g.staff')) {
      const lines = [...staff.children].filter(element => element.tagName.toLowerCase() === 'path')
        .map(element => bounds(element as SVGGraphicsElement)).filter(box => box !== undefined);
      if (!lines.length) continue;
      const top = Math.min(...lines.map(box => box.top)), bottom = Math.max(...lines.map(box => box.bottom));
      const key = `${top.toFixed(3)}:${bottom.toFixed(3)}`;
      const row: StaffRow = grouped.get(key) ?? {system: systemIndex, musicTop: top, musicBottom: bottom,
        lineTop: top, lineBottom: bottom, fontHeight: 0, texts: []};
      const symbols = staff.querySelectorAll<SVGGraphicsElement>('.notehead, g.stem, g.flag, g.ledgerLines, g.rest, g.mRest, g.multiRest, g.clef, g.keySig, g.meterSig, g.beam > polygon');
      for (const symbol of symbols) {
        const box = bounds(symbol);
        if (box) { row.musicTop = Math.min(row.musicTop, box.top); row.musicBottom = Math.max(row.musicBottom, box.bottom); }
      }
      for (const text of staff.querySelectorAll<SVGTextElement>('g.verse g.syl text')) {
        if (!lyrics.has(text)) continue;
        const box = bounds(text);
        if (!box || box.bottom <= box.top) continue;
        row.texts.push(text);
        row.lyricTop = Math.min(row.lyricTop ?? Infinity, box.top);
        row.lyricBottom = Math.max(row.lyricBottom ?? -Infinity, box.bottom);
        row.fontHeight = Math.max(row.fontHeight, box.bottom - box.top);
      }
      grouped.set(key, row);
    }
    const staffRows = [...grouped.values()].sort((a, b) => a.lineTop - b.lineTop);
    // Verovio keeps many ties/slurs next to the staff groups in the measure.
    for (const curve of system.querySelectorAll<SVGGraphicsElement>('g.tie, g.slur')) {
      const box = bounds(curve);
      if (!box || !staffRows.length) continue;
      const center = (box.top + box.bottom) / 2;
      const row = staffRows.reduce((a, b) => Math.abs((a.lineTop + a.lineBottom) / 2 - center) <= Math.abs((b.lineTop + b.lineBottom) / 2 - center) ? a : b);
      row.musicTop = Math.min(row.musicTop, box.top); row.musicBottom = Math.max(row.musicBottom, box.bottom);
    }
    rows.push(...staffRows);
  }
  const plan = planLyricClearance(rows);
  rows.forEach((row, i) => {
    const shift = plan.shifts[i];
    if (!shift) return;
    for (const text of row.texts) {
      const textInverse = text.getScreenCTM()?.inverse();
      if (!textInverse) continue;
      const origin = new DOMPoint(0, 0).matrixTransform(matrix).matrixTransform(textInverse);
      const target = new DOMPoint(0, shift).matrixTransform(matrix).matrixTransform(textInverse);
      text.setAttribute('y', String((Number(text.getAttribute('y')) || 0) + target.y - origin.y));
    }
  });
  const bottom = Math.max(0, ...rows.map((row, i) => Math.max(row.musicBottom, (row.lyricBottom ?? 0) + plan.shifts[i])));
  return {extraStaff: plan.extraStaff, extraSystem: plan.extraSystem, bottom};
}

const childText = (element: Element, name: string) => element.querySelector(`:scope > ${name}`)?.textContent?.trim() ?? '';
const POSITION_AND_FONT = ['default-x', 'default-y', 'relative-x', 'relative-y', 'font-family', 'font-size', 'font-weight', 'font-style', 'justify', 'halign'];

/** Prepare a display copy. The uploaded file, note durations and ties stay intact. */
export function prepareChineseLyrics(doc: Document) {
  let changed = false;
  for (const part of doc.querySelectorAll('score-partwise > part')) {
    const entries = [...part.querySelectorAll('note > lyric')].map(lyric => {
      const note = lyric.parentElement!;
      const key = `${childText(note, 'staff') || '1'}:${childText(note, 'voice') || '1'}:${lyric.getAttribute('number') || '1'}`;
      return {lyric, key};
    });
    const chineseVerses = new Set(entries.filter(({lyric}) =>
      [...lyric.querySelectorAll(':scope > text')].some(text => hasChineseText(text.textContent ?? ''))).map(entry => entry.key));
    for (const {lyric, key} of entries) {
      if (!chineseVerses.has(key)) continue;
      changed = true;
      // Melisma lines are useful in a printed singing score, but look like
      // stray horizontal strokes in the moving Chinese-lyric presentation.
      lyric.querySelectorAll(':scope > extend').forEach(extend => extend.remove());
      for (const element of [lyric, ...lyric.querySelectorAll(':scope > text')]) {
        POSITION_AND_FONT.forEach(attribute => element.removeAttribute(attribute));
      }
      const texts = [...lyric.querySelectorAll(':scope > text')];
      if (!texts.some(text => text.textContent?.trim())) { lyric.remove(); continue; }
      // Reserve extra engraving width for real CJK glyphs and punctuation.
      // Padding is stripped from the final SVG before it becomes a texture.
      texts.at(-1)!.textContent = paddedLyricText(texts.at(-1)!.textContent ?? '');
    }
  }
  return changed;
}

/** Center visible lyric ink on its notehead after applying the actual CJK font. */
export async function alignChineseLyrics(root: SVGSVGElement) {
  if (document.fonts) await document.fonts.load(`16px ${CHINESE_LYRIC_FONT}`, '汉字');
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-30000px;top:0;width:1600px;visibility:hidden;pointer-events:none';
  host.append(root);
  document.body.append(host);
  try {
    const lyrics = new Set<SVGTextElement>();
    for (const note of root.querySelectorAll<SVGGElement>('g.note')) {
      const head = note.querySelector<SVGGraphicsElement>('.notehead');
      const headMatrix = head?.getScreenCTM();
      if (!head || !headMatrix) continue;
      const headBox = head.getBBox();
      for (const text of note.querySelectorAll<SVGTextElement>('g.verse g.syl text')) {
        const content = text.textContent ?? '';
        if (!hasChineseText(content) && !content.includes(LYRIC_PADDING)) continue;
        // Change only text nodes; keep verse and syllable groups separate.
        const walker = document.createTreeWalker(text, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) node.nodeValue = cleanLyricPadding(node.nodeValue ?? '');
        text.setAttribute('font-family', CHINESE_LYRIC_FONT);
        const matrix = text.getScreenCTM();
        if (!matrix) continue;
        const center = new DOMPoint(headBox.x + headBox.width / 2, headBox.y + headBox.height / 2)
          .matrixTransform(matrix.inverse().multiply(headMatrix));
        const box = text.getBBox();
        const x = Number(text.getAttribute('x')) || 0;
        text.setAttribute('x', String(centeredLyricX(x, box, center.x)));
        lyrics.add(text);
      }
    }
    return spaceChineseLyrics(root, lyrics);
  } finally {
    host.remove();
  }
}
