import { addArchitecturalMass, type ArchitecturalMassSpec, type YueyangBuildContext } from './primitives';

const EAVE_PROFILE: [number, number][] = [
  [-0.5, -0.12], [-0.43, 0.02], [-0.18, 0.11], [0, 0.13],
  [0.18, 0.11], [0.43, 0.02], [0.5, -0.12], [0.42, -0.2], [-0.42, -0.2],
];

const FINIAL_PROFILE: [number, number][] = [
  [0.18, -0.5], [0.28, -0.32], [0.12, -0.12], [0.22, 0.05], [0.1, 0.25], [0.03, 0.5],
];

const ROOF_MASSES: ArchitecturalMassSpec[] = [
  {
    id: 'lower-eave',
    name: 'Lower swept eave',
    material: 'glazed-tile',
    primitive: 'extrude',
    dimensions: [18.6, 1.814388041108689, 15.5],
    position: [0, 6.7132357521021495, -7.75],
    profilePoints: EAVE_PROFILE,
    role: 'roof-shell',
  },
  {
    id: 'middle-eave',
    name: 'Middle swept eave',
    material: 'glazed-tile',
    primitive: 'extrude',
    dimensions: [15.6, 1.6329492369978202, 12.9],
    position: [0, 11.188726253503583, -6.45],
    profilePoints: EAVE_PROFILE,
    role: 'roof-shell',
  },
  {
    id: 'helmet-roof',
    name: 'Curved helmet roof blockout',
    material: 'glazed-tile',
    primitive: 'helmet',
    dimensions: [12.5, 3.870694487698537, 10.4],
    position: [0, 16.389971971348494, -5.2],
    role: 'roof-shell',
  },
  {
    id: 'roof-finial',
    name: 'Central roof finial',
    material: 'gold-accent',
    primitive: 'lathe',
    dimensions: [0.65, 1.6329492369978202, 0.65],
    position: [0, 18.603525381501093, 0],
    profilePoints: FINIAL_PROFILE,
    latheSegments: 20,
    role: 'ornament',
  },
];

export function buildRoof(ctx: YueyangBuildContext): void {
  for (const spec of ROOF_MASSES) addArchitecturalMass(ctx, spec);
}
