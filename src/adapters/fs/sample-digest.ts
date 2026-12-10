import { createHash } from "node:crypto";
import { open } from "node:fs/promises";
import { readFully } from "./full-io";

const edgeBytes = 4096;
const innerBytes = 512;
const innerSamples = 14;

/** [position, length] of every sample, in the order they are hashed. */
function samplePlan(extent: number): Array<[number, number]> {
  const head = Math.min(edgeBytes, extent);
  const plan: Array<[number, number]> = [[0, head]];
  if (extent <= head) return plan;
  if (extent > 16 * edgeBytes) {
    for (let k = 1; k <= innerSamples; k++) plan.push([Math.floor((extent / (innerSamples + 1)) * k), innerBytes]);
  }
  const tail = Math.min(edgeBytes, extent - head);
  plan.push([extent - tail, tail]);
  return plan;
}

/** Digest of the first and last 4 KiB of [0, extent) and of 14 evenly
 *  spaced 512 byte samples: 16 small reads at most, whatever the size. Not
 *  a checksum: it only tells "same file, maybe appended to" from
 *  "rewritten". */
export async function sampleDigest(filePath: string, extent: number): Promise<string> {
  const hash = createHash("sha256");
  hash.update(String(extent));
  if (extent <= 0) return hash.digest("hex");
  const plan = samplePlan(extent);
  const buffer = Buffer.allocUnsafe(plan.reduce((sum, [, length]) => sum + length, 0));
  const file = await open(filePath, "r");
  let got: number[];
  try {
    // Independent positioned reads: issued together, hashed in order.
    let at = 0;
    got = await Promise.all(
      plan.map(([position, length]) => {
        const slot = buffer.subarray(at, at + length);
        at += length;
        return readFully(file, slot, length, position);
      }),
    );
  } finally {
    await file.close();
  }
  let at = 0;
  plan.forEach(([, length], i) => {
    hash.update(String(got[i]));
    hash.update(buffer.subarray(at, at + got[i]));
    at += length;
  });
  return hash.digest("hex");
}
