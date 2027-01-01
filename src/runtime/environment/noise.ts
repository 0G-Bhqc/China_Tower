export function hashAngle(seed: number): number {
  const value = Math.sin(seed * 127.1) * 43758.5453;
  return (value - Math.floor(value)) * Math.PI * 2;
}

export function hashNoise(seed: number, salt: number): number {
  const value = Math.sin(seed * 269.5 + salt * 183.3) * 43758.5453;
  return value - Math.floor(value);
}

export function disposeMaterial(material: import('three').Material | import('three').Material[]): void {
  for (const item of Array.isArray(material) ? material : [material]) item.dispose();
}
