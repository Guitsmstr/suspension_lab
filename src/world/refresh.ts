import type * as THREE from 'three';

const keep = (): void => {};

/** Uploads the first `length` numbers of an attribute, whose one range is kept: a new one per upload would be garbage every frame. */
export function refresh(attribute: THREE.BufferAttribute, length: number): void {
  const { updateRanges } = attribute;
  if (updateRanges.length === 0) {
    attribute.addUpdateRange(0, 0);
    attribute.clearUpdateRanges = keep;
  }
  updateRanges[0].count = length;
  attribute.needsUpdate = true;
}
