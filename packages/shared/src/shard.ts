import { SHARD_COUNT } from "./constants.js";

/**
 * Computes deterministic 32-bit FNV-1a hash for shard assignment.
 */
export function fnv1a32(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * Maps a Firebase uid to a stable shard index [0, SHARD_COUNT - 1].
 */
export function computeShard(uid: string): number {
  return fnv1a32(uid) % SHARD_COUNT;
}
