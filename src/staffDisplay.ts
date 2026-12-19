import type {ScoreProject, ViewSettings} from './types';

export function displayedStaffs(project: ScoreProject) {
  return [...new Set(project.events.map(event => event.staff))].sort((a, b) => a - b);
}

export function staffColor(staff: number, count: number, settings: Pick<ViewSettings, 'violet' | 'amber' | 'staffColors'>) {
  const custom = settings.staffColors?.[staff];
  if (custom && /^#[0-9a-f]{6}$/i.test(custom)) return custom;
  if (count <= 2) return staff === 1 ? settings.violet : settings.amber;
  if (staff === 1) return '#78dcff';
  if (staff === 2) return settings.violet;
  if (staff === 3) return settings.amber;
  return ['#99e5ac', '#ff9ed0', '#c9afff'][(staff - 4) % 3];
}
