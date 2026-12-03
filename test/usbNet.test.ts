// SPDX-License-Identifier: Apache-2.0
import { test } from "node:test";
import assert from "node:assert/strict";

import { REPORT_MAX_AGE_MS, reportTracker, usbNetView } from "../src/state/usbNet.ts";

const ADDR = "198.51.100.3";

test("no USB network function, no pill and no row", () => {
  const v = usbNetView({ active: "ethernet", ip4: "192.0.2.10", usb: null }, true);
  assert.equal(v.pill, null);
  assert.equal(v.ownRow, "");
  assert.equal(v.showMain, true);
});

test("a current report shows the link as it is", () => {
  assert.equal(usbNetView({ usb: { up: false, ip4: "" } }, true).pill, "off");
  assert.equal(usbNetView({ usb: { up: true, ip4: "" } }, true).pill, "waiting");
  const carrying = usbNetView({ active: "usb", ip4: ADDR, usb: { up: true, ip4: ADDR } }, true);
  assert.deepEqual(carrying, { pill: "address", ownRow: "", mainIsUsb: true, showMain: true });
  /* another link carries the traffic: the USB address gets its own row, even when
     both networks gave out the same number */
  const beside = usbNetView({ active: "ethernet", ip4: ADDR, usb: { up: true, ip4: ADDR } }, true);
  assert.deepEqual(beside, { pill: "address", ownRow: ADDR, mainIsUsb: false, showMain: true });
});

test("after lost contact the USB link is unknown until a new report arrives", () => {
  /* the last report had the link up with an address; contact came back over
     Ethernet before the next report */
  const beside = usbNetView({ active: "ethernet", ip4: "192.0.2.10", usb: { up: true, ip4: ADDR } }, false);
  assert.equal(beside.pill, "unknown");
  assert.equal(beside.ownRow, "");
  assert.equal(beside.showMain, true); /* Ethernet's address is last-known like the rest */
  /* the USB link carried the traffic: its address is not listed as reachable */
  const carrying = usbNetView({ active: "usb", ip4: ADDR, usb: { up: true, ip4: ADDR } }, false);
  assert.equal(carrying.pill, "unknown");
  assert.equal(carrying.showMain, false);
  assert.equal(carrying.ownRow, "");
});

test("only a report asked for in contact, with none lost since, is current", () => {
  const r = reportTracker();
  assert.equal(r.answer(r.ask()), "current");

  /* asked before contact was lost, answered after it came back */
  const before = r.ask();
  r.polled(false);
  r.polled(true);
  assert.equal(r.answer(before), "stale");

  /* asked while out of contact, answered after it came back */
  r.polled(false);
  const during = r.ask();
  r.polled(true);
  assert.equal(r.answer(during), "stale");

  /* asked after contact came back */
  assert.equal(r.answer(r.ask()), "current");
});

test("a failed first poll makes the report stale, until a new one arrives", () => {
  /* the console loads the system report, then its first status poll fails:
     there was no contact to lose, but the report is no longer current */
  const r = reportTracker();
  r.answer(r.ask());
  assert.equal(r.fresh(), true);
  r.polled(false);
  assert.equal(r.fresh(), false);
  /* contact over another link: still stale until a report says otherwise */
  r.polled(true);
  assert.equal(r.fresh(), false);
  r.answer(r.ask());
  assert.equal(r.fresh(), true);
  /* every failure counts, not only the first: one failure after another */
  r.polled(false);
  const during = r.ask();
  r.polled(false);
  r.polled(true);
  r.answer(during);
  assert.equal(r.fresh(), false);
});

test("a stale report applied after a current one is not fresh", () => {
  const r = reportTracker();
  r.answer(r.ask());
  r.polled(false);
  const during = r.ask();
  r.polled(true);
  assert.equal(r.answer(during), "stale");
  assert.equal(r.fresh(), false);
});

test("a reply older than one already applied is dropped", () => {
  const r = reportTracker();
  const older = r.ask();
  const newer = r.ask();
  assert.equal(r.answer(newer), "current");
  assert.equal(r.answer(older), "drop");
});

test("a report goes stale when no newer one comes, even while contact holds", () => {
  let t = 1_000_000;
  const r = reportTracker(() => t);
  r.polled(true);
  r.answer(r.ask());
  /* the video poll keeps succeeding, the system reports stop */
  t += REPORT_MAX_AGE_MS;
  r.polled(true);
  assert.equal(r.fresh(), true);
  t += 1;
  r.polled(true);
  assert.equal(r.fresh(), false);
  /* the next report is current again */
  r.answer(r.ask());
  assert.equal(r.fresh(), true);
});

test("a report's age is measured on a monotonic clock, not the wall clock", (t) => {
  let mono = 1_000_000;
  let wall = 1_700_000_000_000;
  t.mock.method(performance, "now", () => mono);
  t.mock.method(Date, "now", () => wall);
  const r = reportTracker();
  r.polled(true);
  r.answer(r.ask());
  /* the computer's clock is set back an hour while the reports stop */
  mono += REPORT_MAX_AGE_MS + 1;
  wall -= 3_600_000;
  assert.equal(r.fresh(), false);
});

test("a report's age counts from when it was asked for", () => {
  let t = 1_000_000;
  const r = reportTracker(() => t);
  r.polled(true);
  const slow = r.ask();
  t += REPORT_MAX_AGE_MS + 1;
  /* a reply that took longer than a report lasts arrives already stale */
  assert.equal(r.answer(slow), "current");
  assert.equal(r.fresh(), false);
});

test("a report says how long it stays current, so expiry needs no poll", () => {
  let t = 1_000_000;
  const r = reportTracker(() => t);
  assert.equal(r.freshFor(), 0);
  r.answer(r.ask());
  assert.equal(r.freshFor(), REPORT_MAX_AGE_MS + 1);
  /* looking again once that has passed finds it stale, with nothing polled */
  t += r.freshFor();
  assert.equal(r.fresh(), false);
  assert.equal(r.freshFor(), 0);
  /* and one last moment before, it is still current */
  r.answer(r.ask());
  t += r.freshFor() - 1;
  assert.equal(r.fresh(), true);
});

test("how long a report stays current comes from one reading of the clock", () => {
  /* a clock that moves on with every reading, as a busy page's does */
  let t = 0;
  const r = reportTracker(() => t++);
  r.answer(r.ask()); /* asked at 0 */
  t = REPORT_MAX_AGE_MS;
  /* at exactly the limit it is still current, for one more millisecond */
  assert.equal(r.freshFor(), 1);
  t = REPORT_MAX_AGE_MS;
  assert.equal(r.fresh(), true);
  assert.equal(r.freshFor(), 0); /* the clock has moved on: now stale */
});

test("signing back in starts over: the new report is current, an old reply is not", () => {
  const r = reportTracker();
  r.answer(r.ask());
  const before = r.ask();
  /* the video poll is refused: signed out */
  r.polled(false);
  r.started();
  const after = r.ask();
  assert.equal(r.answer(after), "current");
  assert.equal(r.fresh(), true);
  assert.equal(r.answer(before), "drop");
  /* a reply asked for before the sign-in, arriving first, is stale, also when
     another request than the video poll met the sign-out */
  const r2 = reportTracker();
  const old = r2.ask();
  r2.started();
  assert.equal(r2.answer(old), "stale");
  assert.equal(r2.fresh(), false);
});

test("the pill says why the USB network is off", () => {
  const base = { active: "ethernet", ip4: "192.0.2.10" };
  assert.equal(usbNetView({ ...base, usb: { up: false, ip4: "", leftOutBy: "Nintendo Switch" } }, true).pill, "profile");
  assert.equal(usbNetView({ ...base, usb: { up: true, ip4: "", dropped: "subnet" } }, true).pill, "subnet");
  assert.equal(usbNetView({ ...base, usb: { up: true, ip4: "", dropped: "range" } }, true).pill, "range");
  assert.equal(usbNetView({ ...base, usb: { up: true, ip4: "198.51.100.3", dropped: "" } }, true).pill, "address");
});
