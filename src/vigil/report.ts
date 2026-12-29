/**
 * Reads a Vigil compliance report and re-does its integrity checks in the browser.
 *
 * The report is canonical JSON: sorted keys, no spaces, numbers written the way Python writes
 * them (134500.0 stays 134500.0). JavaScript would write some of those numbers differently, so
 * nothing here is ever re-serialised. The file is hashed as the bytes that arrived, and each
 * alert is hashed as the exact slice of those bytes it occupies.
 *
 * The tree is the one Vigil uses (src/vigil/chain/merkle.py): Certificate Transparency's
 * Merkle tree over SHA-256, RFC 6962 / RFC 9162.
 */

export const REPORT_URL = "/vigil/quickstart.json";
/** SHA-256 of the example report, as published in the Vigil repository (docs/examples/README.md). */
export const PUBLISHED_FINGERPRINT =
  "899390c1b7bf7339b520018762da8fa415d161a6627f739108d52cd7a83734e8";

export type Severity = "CRITICAL" | "HIGH" | "MEDIUM" | "LOW" | "INFO";
export type Alert = {
  alert_id: string;
  competitor: string;
  control: string;
  counterparties: string[];
  description: string;
  evidence: number[];
  metrics: Record<string, number | string | boolean | null>;
  orders: number[];
  regulations: string[];
  severity: Severity;
  time_start: number;
  time_end: number;
  title: string;
};
export type Regulation = {
  authority: string;
  citation: string;
  jurisdiction: string;
  key: string;
  summary: string;
  title: string;
  url: string;
};
export type Control = {
  category: string;
  description: string;
  key: string;
  severity: Severity;
  title: string;
};
export type Participant = {
  alerts: number;
  controls_triggered: string[];
  exchange: { status: string; breach_reason: string | null };
  worst_severity: Severity | null;
};
export type Report = {
  alerts: Alert[];
  alerts_merkle_root: string;
  match: { duration_seconds: number; events: number; teams: string[] };
  participants: Record<string, Participant>;
  regulations_cited: Record<string, Regulation>;
  rulebook: {
    controls_run: Record<string, Control>;
    sha256: string;
    version: number;
  };
  summary: {
    alerts: number;
    integrity: { discrepancies: number; trade_reports_checked: number };
    participants_flagged: string[];
  };
};
export type Range = readonly [start: number, end: number];
export type Inspection = {
  report: Report;
  /** Where each alert sits in the file, in the report's own order. */
  ranges: Range[];
  leaves: Uint8Array[];
  fingerprint: string;
  root: string;
};

const QUOTE = 0x22;
const BACKSLASH = 0x5c;
const opens = (byte: number) => byte === 0x7b || byte === 0x5b;
const closes = (byte: number) => byte === 0x7d || byte === 0x5d;

/** A failure worded for the visitor. Anything else is a fault and gets a generic message. */
export class ReportError extends Error {}

export const hex = (bytes: Uint8Array) =>
  Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");

export async function sha256(...parts: Uint8Array[]): Promise<Uint8Array> {
  const data = new Uint8Array(
    parts.reduce((sum, part) => sum + part.length, 0),
  );
  let offset = 0;
  for (const part of parts) {
    data.set(part, offset);
    offset += part.length;
  }
  return new Uint8Array(await crypto.subtle.digest("SHA-256", data));
}

// Leaves and interior nodes are hashed with different prefixes, so a node can never be
// passed off as a leaf.
export const leafHash = (data: Uint8Array) => sha256(Uint8Array.of(0), data);
const nodeHash = (left: Uint8Array, right: Uint8Array) =>
  sha256(Uint8Array.of(1), left, right);

/** The largest power of two strictly less than n. */
function split(n: number) {
  let k = 1;
  while (k * 2 < n) k *= 2;
  return k;
}

/** Merkle tree hash of already-hashed leaves. */
export async function rootOf(leaves: Uint8Array[]): Promise<Uint8Array> {
  if (leaves.length === 0) return sha256();
  if (leaves.length === 1) return leaves[0];
  const k = split(leaves.length);
  return nodeHash(
    await rootOf(leaves.slice(0, k)),
    await rootOf(leaves.slice(k)),
  );
}

/** The audit path for one leaf: sibling hashes from the leaf up to the root. */
export async function inclusionProof(
  leaves: Uint8Array[],
  index: number,
): Promise<Uint8Array[]> {
  if (index < 0 || index >= leaves.length)
    throw new RangeError("leaf index out of range");
  if (leaves.length === 1) return [];
  const k = split(leaves.length);
  return index < k
    ? [
        ...(await inclusionProof(leaves.slice(0, k), index)),
        await rootOf(leaves.slice(k)),
      ]
    : [
        ...(await inclusionProof(leaves.slice(k), index - k)),
        await rootOf(leaves.slice(0, k)),
      ];
}

/** Check an audit path (RFC 9162, section 2.1.3.2). `leaf` is the leaf hash. */
export async function verifyInclusion(
  leaf: Uint8Array,
  index: number,
  size: number,
  proof: Uint8Array[],
  root: Uint8Array,
): Promise<boolean> {
  if (index < 0 || index >= size) return false;
  if ([leaf, root, ...proof].some((value) => value.length !== 32)) return false;
  let node = index;
  let last = size - 1;
  let current = leaf;
  for (const sibling of proof) {
    if (last === 0) return false;
    if (node & 1 || node === last) {
      current = await nodeHash(sibling, current);
      if (!(node & 1))
        while (node && !(node & 1)) {
          node >>= 1;
          last >>= 1;
        }
    } else {
      current = await nodeHash(current, sibling);
    }
    node >>= 1;
    last >>= 1;
  }
  return last === 0 && hex(current) === hex(root);
}

/** Byte ranges of the elements of the report's top-level `alerts` array. */
export function alertRanges(bytes: Uint8Array): Range[] {
  const key = new TextEncoder().encode('"alerts":[');
  const startsWithKey = (at: number) =>
    key.every((byte, i) => bytes[at + i] === byte);
  let depth = 0;
  let inString = false;
  let escaped = false;
  let i = 0;
  for (; i < bytes.length; i++) {
    const byte = bytes[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (byte === BACKSLASH) escaped = true;
      else if (byte === QUOTE) inString = false;
    } else if (byte === QUOTE) {
      if (depth === 1 && startsWithKey(i)) break;
      inString = true;
    } else if (opens(byte)) depth++;
    else if (closes(byte)) depth--;
  }
  if (i >= bytes.length)
    throw new ReportError("The report has no alerts array.");
  const ranges: Range[] = [];
  let begin = 0;
  depth = 0;
  inString = false;
  escaped = false;
  for (i += key.length; i < bytes.length; i++) {
    const byte = bytes[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (byte === BACKSLASH) escaped = true;
      else if (byte === QUOTE) inString = false;
    } else if (byte === QUOTE) inString = true;
    else if (opens(byte)) {
      if (depth === 0) begin = i;
      depth++;
    } else if (closes(byte)) {
      if (depth === 0) return ranges;
      depth--;
      if (depth === 0) ranges.push([begin, i + 1]);
    }
  }
  throw new ReportError("The report's alerts array is not closed.");
}

export async function fetchReport(signal?: AbortSignal): Promise<Uint8Array> {
  const response = await fetch(REPORT_URL, { signal }).catch(() => null);
  if (!response?.ok)
    throw new ReportError(
      response
        ? `The report could not be loaded (${response.status}).`
        : "The report could not be loaded.",
    );
  return new Uint8Array(await response.arrayBuffer());
}

export async function inspect(bytes: Uint8Array): Promise<Inspection> {
  if (!globalThis.crypto?.subtle)
    throw new ReportError("This browser cannot compute SHA-256 on this page.");
  let report: Report;
  try {
    report = JSON.parse(new TextDecoder().decode(bytes)) as Report;
  } catch {
    // A host that answers a missing file with its own page would land here.
    throw new ReportError("The file that was served is not the report.");
  }
  if (!Array.isArray(report?.alerts) || !report.rulebook?.controls_run)
    throw new ReportError("The file that was served is not the report.");
  const ranges = alertRanges(bytes);
  if (ranges.length !== report.alerts.length)
    throw new ReportError(
      "The report's alerts could not be located in the file.",
    );
  const leaves = await Promise.all(
    ranges.map(([start, end]) => leafHash(bytes.subarray(start, end))),
  );
  return {
    report,
    ranges,
    leaves,
    fingerprint: hex(await sha256(bytes)),
    root: hex(await rootOf(leaves)),
  };
}

/**
 * A copy of the report with one alert's severity rewritten: the smallest edit someone hiding
 * a finding might make. Only the copy changes; it is never stored or sent anywhere.
 */
export function tamper(
  bytes: Uint8Array,
  [start, end]: Range,
  severity: Severity,
): { bytes: Uint8Array; from: Severity; to: Severity } {
  const to: Severity = severity === "LOW" ? "INFO" : "LOW";
  const alert = new TextDecoder().decode(bytes.subarray(start, end));
  const field = `"severity":"${severity}"`;
  const at = alert.indexOf(field);
  if (at < 0) throw new ReportError("The alert has no severity to change.");
  const edited = new TextEncoder().encode(
    alert.slice(0, at) + `"severity":"${to}"` + alert.slice(at + field.length),
  );
  const copy = new Uint8Array(bytes.length - (end - start) + edited.length);
  copy.set(bytes.subarray(0, start));
  copy.set(edited, start);
  copy.set(bytes.subarray(end), start + edited.length);
  return { bytes: copy, from: severity, to };
}
