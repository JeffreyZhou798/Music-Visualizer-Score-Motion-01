import type {ScoreDirection, ScoreProject} from './types';

const SVG_NS = 'http://www.w3.org/2000/svg';
// Never counter-reflect a complete note/chord/beam/stem: its stem, flag,
// grace slash, beam, ledger lines and curves must share the system mirror.
// Only independent glyphs are turned upright around their own centers.
const KEEP_UPRIGHT = '.notehead, g.rest, g.mRest, g.multiRest, g.clef, g.keySig, g.meterSig, g.dynam, g.dir, g.tempo, g.text, g.ending text, g.rehearsal, g.artic, g.ornam, g.fermata, g.accid, g.lyric, g.syl, g.harm';

function centerIn(element: SVGGraphicsElement, spaceInverse: DOMMatrix) {
  const matrix = element.getScreenCTM();
  if (!matrix) return undefined;
  const box = element.getBBox();
  return new DOMPoint(box.x + box.width / 2, box.y + box.height / 2)
    .matrixTransform(spaceInverse.multiply(matrix));
}

function keepGlyphsUpright(system: SVGGElement) {
  const nodes = [...system.querySelectorAll<SVGGraphicsElement>(KEEP_UPRIGHT)]
    .filter(node => !node.parentElement?.closest(KEEP_UPRIGHT));
  // Measure before inserting wrappers so neighboring glyphs cannot change
  // the coordinate space or mirror axis used by later elements.
  const placements = nodes.flatMap(node => {
    const parent = node.parentElement;
    if (!(parent instanceof SVGGraphicsElement) || !(node instanceof SVGGraphicsElement)) return [];
    const inverse = parent.getScreenCTM()?.inverse();
    const center = inverse && centerIn(node, inverse);
    return center && Number.isFinite(center.x) ? [{node, parent, centerX: center.x}] : [];
  });
  for (const {node, parent, centerX} of placements) {
    const wrapper = document.createElementNS(SVG_NS, 'g');
    wrapper.setAttribute('transform', `translate(${2 * centerX} 0) scale(-1 1)`);
    parent.insertBefore(wrapper, node);
    wrapper.appendChild(node);
  }
}

/** Derives a display-only project from its canonical left-to-right score. */
export function applyScoreDirection(project: ScoreProject, direction: ScoreDirection): ScoreProject {
  if (direction !== 'serpentine') return project;
  const xml = new DOMParser().parseFromString(project.svg, 'image/svg+xml');
  const root = xml.documentElement as unknown as SVGSVGElement;
  if (xml.querySelector('parsererror') || root.tagName.toLowerCase() !== 'svg') return project;

  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-30000px;top:0;width:1600px;pointer-events:none;visibility:hidden';
  host.append(root);
  document.body.append(host);
  try {
    const systems = [...root.querySelectorAll<SVGGElement>('g.system')];
    const viewBox = root.viewBox.baseVal;
    const originX = viewBox.x;
    const originY = viewBox.y;
    systems.forEach((system, index) => {
      if (index % 2 === 0) return;
      // Freeze the axis from the original engraving, before changing glyphs.
      const box = system.getBBox();
      const centerX = box.x + box.width / 2;
      if (!Number.isFinite(centerX)) throw new Error('Invalid system geometry');
      keepGlyphsUpright(system);
      const original = system.getAttribute('transform');
      const mirror = `translate(${2 * centerX} 0) scale(-1 1)`;
      system.setAttribute('transform', original ? `${original} ${mirror}` : mirror);
    });

    // Measure actual transformed noteheads, using the same cropped coordinate
    // origin as scoreProcessor. Do not assume a global x reflection matches
    // note glyph centers, nested page transforms or an offset viewBox.
    const rootInverse = root.getScreenCTM()?.inverse();
    if (!rootInverse) return project;
    const positions = new Map<string, {x: number; y: number}>();
    for (const [index, system] of systems.entries()) {
      if (index % 2 === 0) continue;
      for (const note of system.querySelectorAll<SVGGElement>('g.note[id]')) {
        const head = note.querySelector<SVGGraphicsElement>('.notehead');
        if (!head) continue;
        const point = centerIn(head, rootInverse);
        if (point && Number.isFinite(point.x) && Number.isFinite(point.y)) {
          positions.set(note.id, {x: point.x - originX, y: point.y - originY});
        }
      }
    }
    const events = project.events.map(event => {
      if (event.system % 2 === 0) return event;
      const position = positions.get(event.scoreId);
      // Never publish a partially mirrored score with stale landing positions.
      if (!position) throw new Error(`Missing mirrored notehead: ${event.scoreId}`);
      return {...event, ...position};
    });
    return {...project, svg: new XMLSerializer().serializeToString(root), events};
  } catch (error) {
    console.warn('Serpentine layout could not be applied safely; using the original score.', error);
    return project;
  } finally {
    host.remove();
  }
}

/** Removes only SVG page fills so the original notation stays aligned over a translucent sheet. */
export function withoutScorePaper(project: ScoreProject): ScoreProject {
  const xml = new DOMParser().parseFromString(project.svg, 'image/svg+xml');
  const root = xml.documentElement;
  if (xml.querySelector('parsererror') || root.tagName.toLowerCase() !== 'svg') return project;
  root.querySelectorAll('rect').forEach(rect => {
    if (rect.parentElement?.tagName.toLowerCase() === 'svg') rect.remove();
  });
  return {...project, svg: new XMLSerializer().serializeToString(root)};
}

/** Joins engraved systems into one left-to-right score ribbon for the forest presentation. */
export function applyContinuousScore(project: ScoreProject): ScoreProject {
  const xml = new DOMParser().parseFromString(project.svg, 'image/svg+xml');
  const root = xml.documentElement as unknown as SVGSVGElement;
  if (xml.querySelector('parsererror') || root.tagName.toLowerCase() !== 'svg') return project;
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-30000px;top:0;width:1600px;pointer-events:none;visibility:hidden';
  host.append(root);
  document.body.append(host);
  try {
    const rootInverse = root.getScreenCTM()?.inverse();
    if (!rootInverse) return project;
    const systems = [...root.querySelectorAll<SVGGElement>('g.system')];
    if (systems.length < 2) return project;
    const bounds = systems.map(system => {
      const box = system.getBBox();
      const matrix = rootInverse.multiply(system.getScreenCTM()!);
      const points = [
        new DOMPoint(box.x, box.y), new DOMPoint(box.x + box.width, box.y),
        new DOMPoint(box.x, box.y + box.height), new DOMPoint(box.x + box.width, box.y + box.height),
      ].map(point => point.matrixTransform(matrix));
      return {
        left: Math.min(...points.map(point => point.x)), top: Math.min(...points.map(point => point.y)),
        width: Math.max(...points.map(point => point.x)) - Math.min(...points.map(point => point.x)),
        height: Math.max(...points.map(point => point.y)) - Math.min(...points.map(point => point.y)),
      };
    });
    const commonTop = Math.min(...bounds.map(box => box.top));
    const gap = 72;
    let cursor = 80;
    const offsets = bounds.map(box => {
      const offset = {x: cursor - box.left, y: commonTop - box.top};
      cursor += box.width + gap;
      return offset;
    });

    systems.forEach((system, index) => {
      const parent = system.parentElement;
      if (!(parent instanceof SVGGraphicsElement)) return;
      const parentInverse = parent.getScreenCTM()?.inverse();
      const rootMatrix = root.getScreenCTM();
      if (!parentInverse || !rootMatrix) return;
      const offset = offsets[index];
      const screenOrigin = new DOMPoint(0, 0).matrixTransform(rootMatrix);
      const screenTarget = new DOMPoint(offset.x, offset.y).matrixTransform(rootMatrix);
      const localOrigin = screenOrigin.matrixTransform(parentInverse);
      const localTarget = screenTarget.matrixTransform(parentInverse);
      const wrapper = document.createElementNS(SVG_NS, 'g');
      wrapper.setAttribute('transform', `translate(${localTarget.x - localOrigin.x} ${localTarget.y - localOrigin.y})`);
      parent.insertBefore(wrapper, system);
      wrapper.appendChild(system);
      for (let ancestor: Element | null = wrapper.parentElement; ancestor && ancestor !== root; ancestor = ancestor.parentElement) {
        if (ancestor.tagName.toLowerCase() === 'svg') ancestor.setAttribute('overflow', 'visible');
      }
    });

    const viewBox = root.getAttribute('viewBox')?.split(/[ ,]+/).map(Number);
    const y = viewBox?.[1] ?? 0;
    const height = viewBox?.[3] ?? project.height;
    const width = cursor + 20;
    root.setAttribute('viewBox', `0 ${y} ${width} ${height}`);
    root.setAttribute('width', String(width));
    root.querySelectorAll('svg > rect').forEach(rect => rect.remove());
    const events = project.events.map(event => {
      const offset = offsets[event.system];
      const box = bounds[event.system];
      if (!offset || !box) return event;
      return {...event, x: event.x + offset.x, y: event.y + offset.y};
    });
    return {...project, svg: new XMLSerializer().serializeToString(root), width, height, events};
  } catch {
    return project;
  } finally {
    host.remove();
  }
}
