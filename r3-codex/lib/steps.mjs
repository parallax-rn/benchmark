// R3's check steps (plan 0042): R2's steps (bench/r2/lib/steps.mjs, which run R1's) plus the gestures the tasks need, the same for every arm:
//   {swipe: {on, dx, dy, at, durationMs}}    a finger from the element (its middle, or `at: 'top'` 15% down) moved by dx, dy points (G2, G5, G6)
//   {longPress: id, holdMs}                  a held touch on the element's middle (G4)
//   {drag: {from, to | dy, holdMs, durationMs}}  held at `from`'s middle, then moved to `to`'s middle or dy points down (G3)
//   {scrollTo: id, in, max, collect, durationMs}  swipe up inside `in` (or the screen) until `id` is on screen, at most `max` swipes (G1, G7)
//   {expectUnique: prefix}                   no id with the prefix is on screen twice (G1)
//   {expectNotSeen: [ids]}                   none of the ids was on screen during the scrolls with `collect` (G7)
// The AXe forms are the ones Parallax's live check G proved on React Native core PanResponder lists (plan 0043): a long press is a held
// `touch`; a drag is one `axe batch` (touch down, the hold, a swipe from there), since `axe drag --pre-delay` waits before the touch.
import { spawnSync } from 'node:child_process';
import { axeDriver2, checker as r2Checker } from '../../r2/lib/steps.mjs';

const sleep = ms => new Promise(r => setTimeout(r, ms));
const idOf = n => n.AXUniqueId ?? n.identifier ?? null;
const r = v => String(Math.round(v));

/** The AXe command lines of each gesture (pure, so the tests read them). */
export const axeGesture = {
  swipe: (a, b, s) => ['swipe', '--start-x', r(a.x), '--start-y', r(a.y), '--end-x', r(b.x), '--end-y', r(b.y), '--duration', s.toFixed(2)],
  longPress: (p, s) => ['touch', '-x', r(p.x), '-y', r(p.y), '--down', '--up', '--delay', s.toFixed(2)],
  dragBatch: (a, b, holdS, s) => `${[...(holdS > 0 ? [`touch -x ${r(a.x)} -y ${r(a.y)} --down`, `sleep ${holdS.toFixed(3)}`] : []), `swipe --start-x ${r(a.x)} --start-y ${r(a.y)} --end-x ${r(b.x)} --end-y ${r(b.y)} --duration ${s.toFixed(3)}`, 'sleep 0.3'].join('\n')}\n`,
};

export function axeDriver3(udid, bundleId, metroPort) {
  const d = axeDriver2(udid, bundleId, metroPort);
  const axe = args => {
    const res = spawnSync('axe', [...args, '--udid', udid], { encoding: 'utf8' });
    if (res.status !== 0) throw new Error(`axe ${args[0]} failed: ${(res.stderr || res.stdout).trim().slice(0, 200)}`);
  };
  return {
    ...d,
    async swipe(a, b, durationMs = 400) {
      axe(axeGesture.swipe(a, b, durationMs / 1000));
      await sleep(500);
    },
    async longPress(p, holdMs = 800) {
      axe(axeGesture.longPress(p, holdMs / 1000));
      await sleep(500);
    },
    async drag(a, b, holdMs = 600, durationMs = 500) {
      const res = spawnSync('axe', ['batch', '--udid', udid, '--stdin'], { input: axeGesture.dragBatch(a, b, holdMs / 1000, durationMs / 1000), encoding: 'utf8' });
      if (res.status !== 0) throw new Error(`axe drag failed: ${res.stderr.slice(0, 200)}`);
      await sleep(500);
    },
  };
}

const middle = f => ({ x: f.x + f.width / 2, y: f.y + f.height / 2 });
/** The screen's own frame: the first node's (AXe lists the application first). */
export const screenOf = nodes => nodes[0]?.frame ?? { x: 0, y: 0, width: 402, height: 874 };
export const onScreen = (f, s) => f.width > 0 && f.height > 0 && f.y >= s.y && f.y + f.height <= s.y + s.height && f.x >= s.x && f.x + f.width <= s.x + s.width;

export function checker(driver, opts = {}) {
  const r2 = r2Checker(driver, opts);
  const seen = new Set();
  const nodes = () => driver.ui();
  const find = (list, id) => list.find(x => idOf(x) === id) ?? null;
  const need = (list, id) => {
    const n = find(list, id);
    if (!n) throw new Error(`no element ${id}`);
    return n;
  };
  const step = async s => {
    if (s.swipe) {
      const { on, dx = 0, dy = 0, at = 'middle', durationMs = 400 } = s.swipe;
      const f = need(nodes(), on).frame;
      const a = at === 'top' ? { x: f.x + f.width / 2, y: f.y + Math.min(f.height * 0.15, 60) } : middle(f);
      await driver.swipe(a, { x: a.x + dx, y: a.y + dy }, durationMs);
      return { ok: true };
    }
    if (s.longPress) {
      await driver.longPress(middle(need(nodes(), s.longPress).frame), s.holdMs ?? 800);
      return { ok: true };
    }
    if (s.drag) {
      const { from, to, dy, holdMs = 600, durationMs = 500 } = s.drag;
      const list = nodes();
      const a = middle(need(list, from).frame);
      const b = to ? middle(need(list, to).frame) : { x: a.x, y: a.y + dy };
      await driver.drag(a, b, holdMs, durationMs);
      return { ok: true };
    }
    if (s.scrollTo) {
      const max = s.max ?? 8;
      for (let i = 0; ; i += 1) {
        const list = nodes();
        const scr = screenOf(list);
        if (s.collect) for (const n of list) if (idOf(n) && onScreen(n.frame, scr)) seen.add(idOf(n));
        const n = find(list, s.scrollTo);
        if (n && onScreen(n.frame, scr)) return { ok: true, got: `${i} swipes` };
        if (i >= max) return { ok: false, got: `not on screen after ${max} swipes` };
        const area = s.in ? need(list, s.in).frame : scr;
        const x = area.x + area.width / 2;
        await driver.swipe({ x, y: area.y + area.height * 0.75 }, { x, y: area.y + area.height * 0.3 }, s.durationMs ?? 400);
      }
    }
    if (s.expectUnique) {
      const ids = nodes().map(idOf).filter(id => id?.startsWith(s.expectUnique));
      const twice = [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))];
      return { ok: twice.length === 0, got: twice.length ? `twice: ${twice.join(', ')}` : `${ids.length} unique` };
    }
    if (s.expectNotSeen) {
      const hit = s.expectNotSeen.filter(id => seen.has(id));
      return { ok: hit.length === 0, got: hit.length ? `seen: ${hit.join(', ')}` : `${seen.size} ids seen, none of them` };
    }
    const res = await r2.run([s]);
    const { step: _, ...rest } = res.log[0];
    return rest;
  };
  return {
    async run(steps) {
      const log = [];
      for (const s of steps) {
        try {
          const res = await step(s);
          log.push({ step: s, ...res });
          if (!res.ok) return { pass: false, log };
        } catch (e) {
          log.push({ step: s, ok: false, error: String(e.message ?? e) });
          return { pass: false, log };
        }
      }
      return { pass: true, log };
    },
  };
}
