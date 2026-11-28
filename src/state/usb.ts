/*
 * The target's USB port: which functions the settings put on it and whether
 * they fit. The device sends the weight of every set (GET /api/v1/usb), so the
 * math stays in the firmware (usb_budget.c) and this file only looks it up.
 */
export interface UsbPort {
  /** IN endpoints the port has, besides the control one. */
  inMax: number;
  /** Bytes of USB memory (the shared FIFO). */
  memMax: number;
  /** Function names, in bit order. */
  functions: string[];
  /** IN and OUT endpoints of each function. */
  eps: [number, number][];
  /** IN endpoints and bytes of every set, indexed by its mask. */
  sets: [number, number][];
  /** The set on the cable since boot. */
  on: number;
  /** Asked for but left out at boot: no room. */
  leftOut: number;
}

/* Bits, as usb_budget.h numbers them. */
export const USB_FN = {
  keyboard: 0,
  pointer: 1,
  relMouse: 2,
  pad: 3,
  msc: 4,
  serial: 5,
  speaker: 6,
  video: 7,
} as const;
export type UsbFn = keyof typeof USB_FN;

export const bit = (fn: UsbFn): number => 1 << USB_FN[fn];
const HID = bit("keyboard") | bit("pointer") | bit("relMouse");

/* The settings that decide the set. Gamepad choices 2, 4 and 5 are "pad only". */
export const USB_KEYS = ["usb_legacy", "usb_pad", "msc_enable", "usb_serial", "aud_usb"] as const;
const PAD_ALONE = [2, 4, 5];

type Vals = Record<string, unknown>;
const num = (v: unknown): number => Number(v ?? 0) || 0;

/** The set the settings ask for, as kvm_usb_fns_from_settings() works it out. */
export function fnsFromValues(v: Vals, video = false): number {
  const pad = num(v.usb_pad);
  if (PAD_ALONE.includes(pad)) return bit("pad");
  if (num(v.usb_legacy)) return bit("keyboard");
  let fns = HID;
  if (pad === 1 || pad === 3) fns |= bit("pad");
  if (num(v.msc_enable)) fns |= bit("msc");
  if (num(v.usb_serial)) fns |= bit("serial");
  if (num(v.aud_usb)) fns |= bit("speaker");
  if (video) fns |= bit("video");
  return fns;
}

export interface UsbWeight {
  inUsed: number;
  memUsed: number;
  fits: boolean;
}

export function weigh(port: UsbPort, fns: number): UsbWeight {
  const [inUsed, memUsed] = port.sets[fns] ?? [Infinity, Infinity];
  return { inUsed, memUsed, fits: inUsed <= port.inMax && memUsed <= port.memMax };
}

/** Would the settings still fit with @p key set to @p value? */
export function fitsWith(port: UsbPort, values: Vals, key: string, value: unknown): boolean {
  return weigh(port, fnsFromValues({ ...values, [key]: value })).fits;
}

/** IN endpoints a set of functions takes. */
export function inEndpoints(port: UsbPort, fns: number): number {
  let n = 0;
  for (let f = 0; f < port.eps.length; f++) if (fns & (1 << f)) n += port.eps[f][0];
  return n;
}
