import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { bit, fitsWith, fnsFromValues, inEndpoints, weigh, type UsbPort } from "../src/state/usb.ts";

/* The demo's weights, printed from usb_budget.c on a host. */
const port = JSON.parse(
  readFileSync(new URL("../src/demo/fixtures/usb.json", import.meta.url), "utf8"),
) as UsbPort;
const HID = bit("keyboard") | bit("pointer") | bit("relMouse");

test("settings map to functions as the firmware maps them", () => {
  assert.equal(fnsFromValues({}), HID);
  assert.equal(fnsFromValues({ usb_pad: 3, msc_enable: true, usb_serial: 2 }), HID | bit("pad") | bit("msc") | bit("serial"));
  /* pad only, and the old BIOS keyboard, stand alone */
  for (const pad of [2, 4, 5]) assert.equal(fnsFromValues({ usb_pad: pad, msc_enable: 1 }), bit("pad"));
  assert.equal(fnsFromValues({ usb_legacy: 1, msc_enable: 1, aud_usb: 1 }), bit("keyboard"));
  assert.equal(fnsFromValues({}, true), HID | bit("video"));
});

test("the fixture covers every set", () => {
  assert.equal(port.sets.length, 1 << port.functions.length);
  assert.equal(port.eps.length, port.functions.length);
  /* endpoints in a set are the sum of its functions' */
  for (let m = 0; m < port.sets.length; m++) assert.equal(port.sets[m][0], inEndpoints(port, m));
});

test("gamepad, virtual media and serial fit, with no room left for screen sharing", () => {
  const all = { usb_pad: 3, msc_enable: 1, usb_serial: 1 };
  const w = weigh(port, fnsFromValues(all));
  assert.equal(w.inUsed, 7);
  assert.ok(w.fits);
  assert.ok(!weigh(port, fnsFromValues(all, true)).fits);
  /* the serial port goes in next to the pad and media, and back out */
  assert.ok(fitsWith(port, { usb_pad: 3, msc_enable: 1 }, "usb_serial", 1));
  assert.ok(fitsWith(port, all, "usb_serial", 0));
});
