// SPDX-License-Identifier: Apache-2.0
/*
 * The network over the target's USB cable, as the status bar and the network
 * popup show it. The USB link is the one most likely to be gone when the
 * console loses contact (the target restarted or went to sleep), and the
 * console can be back in contact over another link before the next system
 * report says so. So nothing about it counts as current until a report has
 * arrived since contact came back.
 */
export interface UsbNetInfo {
  active?: string;
  ip4?: string;
  usb?: {
    up: boolean;
    ip4: string;
    /** Why there is no address although the target offered one: "subnet"
     *  (Ethernet or Wi-Fi is on it) or "range" (the tailnet's or the hotspot's). */
    dropped?: string;
    /** Turned on, but the active profile's USB mode left it off the port. */
    leftOutBy?: string;
  } | null;
}

export interface UsbNetView {
  /** The pill: null without the function, "unknown" while the report is stale. */
  pill: null | "unknown" | "address" | "waiting" | "off" | "profile" | "subnet" | "range";
  /** The address the USB link has, to list as its own row; "" for none. */
  ownRow: string;
  /** The main IPv4 address is the USB link's, so it is marked as such. */
  mainIsUsb: boolean;
  /** List the main IPv4 address at all: not when it is the USB link's and stale. */
  showMain: boolean;
}

/**
 * @param net    the last system report's network block
 * @param fresh  a report has arrived since the console was last out of contact
 */
export function usbNetView(net: UsbNetInfo | null | undefined, fresh: boolean): UsbNetView {
  const usb = net?.usb;
  const mainIsUsb = net?.active === "usb";
  const showMain = Boolean(net?.ip4) && (fresh || !mainIsUsb);
  if (!usb) return { pill: null, ownRow: "", mainIsUsb, showMain };
  if (!fresh) return { pill: "unknown", ownRow: "", mainIsUsb, showMain };
  return {
    pill: usb.leftOutBy
      ? "profile"
      : usb.ip4
        ? "address"
        : usb.dropped === "subnet"
          ? "subnet"
          : usb.dropped === "range"
            ? "range"
            : usb.up
              ? "waiting"
              : "off",
    /* Its own row while another link carries the traffic, even if both
       networks handed out the same number. */
    ownRow: usb.ip4 && !mainIsUsb ? usb.ip4 : "",
    mainIsUsb,
    showMain,
  };
}

/** A system request, as reportTracker hands it out. */
export interface Ask {
  seq: number;
  epoch: number;
  outOfContact: boolean;
  /** When it was asked for: the report says how things were then. */
  at: number;
}

/**
 * How long a current report stays current without a newer one: three of the
 * console's ten-second system polls. Contact over another link says nothing
 * about the USB link, so the video poll succeeding does not stretch it.
 */
export const REPORT_MAX_AGE_MS = 30_000;

/**
 * Says which system reports are current. A report is current only if it was
 * asked for in contact and contact has not been lost since; and a reply older
 * than one already applied is dropped, as polls can overlap when the device is
 * slow. A report asked for before contact was lost, or while it was, can
 * arrive after contact is back over another link, and then says nothing about
 * the USB link now. And a current report stops being current once it is
 * REPORT_MAX_AGE_MS old, so reports that stop coming (a system request that
 * fails or hangs while the video poll goes on) do not leave the last one
 * standing.
 *
 * @param now  the clock, in milliseconds; monotonic, as a wall clock set back
 *             would make an old report look new
 */
export function reportTracker(now: () => number = () => performance.now()) {
  let asked = 0;
  let applied = 0;
  let epoch = 0;
  let outOfContact = false;
  let currentIn = -1; /* the epoch the last current report arrived in */
  let currentAt = 0; /* when that report was asked for */
  return {
    /**
     * Every status poll's outcome, not only a change: a poll that fails before
     * the console was ever in contact still makes the last report stale.
     */
    polled(ok: boolean): void {
      if (ok) {
        outOfContact = false;
      } else {
        epoch++;
        outOfContact = true;
      }
    },
    ask(): Ask {
      return { seq: ++asked, epoch, outOfContact, at: now() };
    },
    /** "drop" for a reply older than one applied; else apply it, current or not. */
    answer(a: Ask): "drop" | "stale" | "current" {
      if (a.seq < applied) return "drop";
      applied = a.seq;
      const current = !a.outOfContact && a.epoch === epoch;
      currentIn = current ? epoch : -1;
      currentAt = a.at;
      return current ? "current" : "stale";
    },
    /**
     * The report applied last is current, contact has not been lost since, and
     * it is not older than REPORT_MAX_AGE_MS.
     */
    fresh(): boolean {
      return this.freshFor() > 0;
    },
    /**
     * Milliseconds until fresh() turns false by age alone, 0 when it is false
     * already: when to look again, as no poll may finish to do it. Both come
     * from one reading of the clock, so a caller that needs both asks this.
     */
    freshFor(): number {
      const t = now();
      return currentIn === epoch && t - currentAt <= REPORT_MAX_AGE_MS ? currentAt + REPORT_MAX_AGE_MS - t + 1 : 0;
    },
    /**
     * The console starts over, signed in: in contact, as its sign-in just got
     * through. A reply to a request from before stays stale.
     */
    started(): void {
      epoch++;
      outOfContact = false;
    },
  };
}
