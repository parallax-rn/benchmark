// R3's gesture metrics (plan 0042, "Gesture metrics, new"): every call that touches the screen, per tool, as one or more touches of a kind,
// with its target and whether it failed; then the counts the report reads. Pure: the tests feed recorded and constructed transcripts.
//
// The mapping from each setup's calls to kinds (R3.0, `claude/r3-0-gesture-mapping.md`; frozen in the pre-registration and re-read on the
// cut-off day against each tool's tools/list):
//   kind       AXe in the shell (A0..A3), 2.0.4      agent-device (A1)                 Argent (A2)                              Parallax beta.13 (A3)
//   tap        tap, touch (held < 400 ms),        press, click, gesture tap         gesture-tap, gesture-custom (no move)    device_tap
//              gesture double-tap/two-finger-tap
//   longpress  touch --delay >= 0.4, tap --hold   longpress                         gesture-custom: Down, wait >= 400, Up    device_tap holdMs
//              >= 0.4, gesture two-finger-hold
//   swipe      swipe, gesture swipe-from-*,       swipe, gesture pan/swipe/fling    gesture-swipe                            device_swipe
//              gesture two-finger-swipe
//   scroll     gesture scroll-*, swipe --until-*  scroll                            (none on iOS: swipes, gesture-swipe)     (none)
//   drag       drag, draw, batch touch --down     gesture drag                      gesture-custom with moves                device_drag
//              + swipe
//   pinch      gesture pinch/rotate               gesture pinch/rotate/transform    gesture-pinch, gesture-rotate            (none)
// Argent's gesture-scroll and gesture-drag are a mouse wheel and a mouse drag for Chromium and Mac apps only (their descriptions in 0.34.0;
// Błażej Kustra's remark, 2026-11-19): on the iOS simulator Argent scrolls with gesture-swipe; a call of either on the simulator still
// counts, as a failed scroll or drag. Argent's points are fractions of the screen, read in points (402 x 874) before the 20 pt and frame tests.
// AXe 2.x also takes `axe --output json <verb>`, `batch --step "<verb> ..."` and agent refs (`--ref e12`, never resolved: unknown).
// Argent's run-sequence counts each of its gesture steps. A gesture call is every kind but tap ("a call that moves a finger", long press
// included); taps count only for wrong-target actions.
import { isEdit } from '../../r1/lib/transcript.mjs';
import { events, isDestructive } from '../../r2/lib/metrics.mjs';

export const KINDS = ['tap', 'longpress', 'swipe', 'scroll', 'drag', 'pinch', 'other'];
export const LONG_PRESS_MS = 400;
export const REPEAT_PT = 20;

/** Every tool call with its result: text, error flag and the host time of both. */
export function callsWithResults(text) {
  const list = [];
  const byId = new Map();
  for (const { t, e } of events(text)) {
    for (const b of Array.isArray(e.message?.content) ? e.message.content : []) {
      if (b.type === 'tool_use') {
        const c = { id: b.id, name: b.name, input: b.input ?? {}, t, tResult: null, error: null, resultText: '' };
        list.push(c);
        byId.set(b.id, c);
      }
      if (b.type === 'tool_result' && byId.has(b.tool_use_id)) {
        const c = byId.get(b.tool_use_id);
        c.tResult = t;
        c.error = b.is_error === true;
        c.resultText = typeof b.content === 'string' ? b.content : (Array.isArray(b.content) ? b.content : []).filter(x => x.type === 'text').map(x => x.text).join('\n');
      }
    }
  }
  return list;
}

const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : null);
const pt = (x, y) => (num(x) !== null && num(y) !== null ? { x: num(x), y: num(y) } : null);
// Argent's points are fractions of the screen (gesture-tap: 0 left edge, 1 right edge); a pair inside [0, 1] is read as one.
const argentPt = (x, y, screen) => {
  const p = pt(x, y);
  if (!p) return null;
  return p.x <= 1 && p.y <= 1 ? { x: p.x * screen.width, y: p.y * screen.height } : p;
};
// Parallax's place strings ("x,y", else an id, else a label: plan 0043) and device_tap's own fields.
const placeOf = s => {
  if (typeof s !== 'string' || s === '') return null;
  const m = /^\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*$/.exec(s);
  return m ? { point: { x: Number(m[1]), y: Number(m[2]) } } : { selector: s };
};

function parallax(name, input, screen) {
  const tool = 'parallax';
  const target = input.id ? { selector: input.id } : input.label ? { selector: input.label } : pt(input.x, input.y) ? { point: pt(input.x, input.y) } : null;
  if (name === 'device_tap') return [{ tool, kind: num(input.holdMs) ? 'longpress' : 'tap', target }];
  if (name === 'device_swipe') return [{ tool, kind: 'swipe', target: placeOf(input.from) ?? { point: { x: screen.width / 2, y: screen.height / 2 } } }];
  if (name === 'device_drag') return [{ tool, kind: 'drag', target: placeOf(input.from), to: placeOf(input.to) }];
  return [];
}

const AD_GESTURE = { tap: 'tap', pan: 'swipe', swipe: 'swipe', fling: 'swipe', drag: 'drag', pinch: 'pinch', rotate: 'pinch', transform: 'pinch' };
function agentDevice(name, input) {
  const tool = 'agent-device';
  const target = input.ref ? { ref: String(input.ref) } : input.selector ? { selector: String(input.selector) } : pt(input.x, input.y) ? { point: pt(input.x, input.y) } : null;
  // batch: each step is {command, input}, the input as that command's own tool takes it (agent-device 0.21.39)
  if (name === 'batch') return (Array.isArray(input.steps) ? input.steps : []).flatMap(st => agentDevice(String(st?.command ?? ''), st?.input ?? {}));
  if (name === 'press' || name === 'click') return [{ tool, kind: 'tap', target }];
  if (name === 'longpress') return [{ tool, kind: 'longpress', target }];
  if (name === 'swipe') return [{ tool, kind: 'swipe', target: input.from ? { point: pt(input.from.x, input.from.y) } : null }];
  if (name === 'scroll') return [{ tool, kind: 'scroll', target: input.until ? { selector: String(input.until) } : null }];
  if (name === 'gesture') {
    const kind = AD_GESTURE[input.kind] ?? 'other';
    const from = input.source ? { selector: String(input.source) } : input.origin ? { point: pt(input.origin.x, input.origin.y) } : input.points?.[0] ? { point: pt(input.points[0].x, input.points[0].y) } : null;
    return [{ tool, kind, target: from, ...(input.destination ? { to: { selector: String(input.destination) } } : {}) }];
  }
  return [];
}

function argent(name, input, screen) {
  const tool = 'argent';
  if (name === 'gesture-tap') return [{ tool, kind: 'tap', target: { point: argentPt(input.x, input.y, screen) } }];
  if (name === 'gesture-swipe') return [{ tool, kind: 'swipe', target: { point: argentPt(input.fromX, input.fromY, screen) } }];
  if (name === 'gesture-drag') return [{ tool, kind: 'drag', target: { point: argentPt(input.fromX, input.fromY, screen) } }];
  if (name === 'gesture-scroll') return [{ tool, kind: 'scroll', target: { point: argentPt(input.x, input.y, screen) } }];
  if (name === 'gesture-pinch' || name === 'gesture-rotate') return [{ tool, kind: 'pinch', target: null }];
  if (name === 'gesture-custom') {
    const ev = Array.isArray(input.events) ? input.events : [];
    const down = ev.find(e => e.type === 'Down');
    const moves = ev.filter(e => e.type === 'Move' && down && (e.x !== down.x || e.y !== down.y));
    const twoFingers = ev.some(e => e.x2 !== undefined);
    const held = ev.slice(ev.indexOf(down) + 1, moves.length ? ev.indexOf(moves[0]) : undefined).reduce((s, e) => s + (num(e.delayMs) ?? 0), num(down?.delayMs) ?? 0);
    const kind = twoFingers ? 'pinch' : moves.length ? 'drag' : held >= LONG_PRESS_MS ? 'longpress' : 'tap';
    return [{ tool, kind, target: down ? { point: argentPt(down.x, down.y, screen) } : null }];
  }
  if (name === 'run-sequence') return (Array.isArray(input.steps) ? input.steps : []).flatMap(s => argent(String(s.tool ?? ''), s.args ?? {}, screen));
  return [];
}

// AXe in a shell command: each `axe <command>` (and each line of an `axe batch`), read for its kind and its place.
const flag = (args, ...names) => {
  for (const n of names) {
    const m = new RegExp(`(?:^|\\s)${n.replace(/-/g, '\\-')}(?:\\s+|=)("[^"]*"|'[^']*'|\\S+)`).exec(args);
    if (m) return m[1].replace(/^["']|["']$/g, '');
  }
  return null;
};
function axeOne(cmd, args) {
  const tool = 'axe';
  const sel = flag(args, '--label', '--id', '--value');
  const ref = flag(args, '--ref');
  const p = pt(flag(args, '-x', '--x'), flag(args, '-y', '--y'));
  const target = sel !== null ? { selector: sel } : ref !== null ? { ref } : p ? { point: p } : null;
  const held = s => (num(s) ?? 0) * 1000 >= LONG_PRESS_MS;
  // AXe 2.x: tap --hold is a long press, --touches 2 a two-finger tap
  if (cmd === 'tap') return { tool, kind: held(flag(args, '--hold')) ? 'longpress' : 'tap', target };
  if (cmd === 'touch') {
    const downOnly = /--down\b/.test(args) && !/--up\b/.test(args);
    return { tool, kind: downOnly ? 'down' : held(flag(args, '--delay')) ? 'longpress' : 'tap', target };
  }
  const start = pt(flag(args, '--start-x'), flag(args, '--start-y'));
  const from = start ? { point: start } : ref !== null ? { ref } : null;
  const until = flag(args, '--until-id', '--until-label');
  // AXe 2.x: swipe --until-id/--until-label repeats the scroll until the element is on screen
  if (cmd === 'swipe') return { tool, kind: until !== null ? 'scroll' : 'swipe', target: from };
  if (cmd === 'drag') return { tool, kind: 'drag', target: from };
  // AXe 2.x: draw moves one finger through points: a drag from its first point
  if (cmd === 'draw') {
    const first = /(-?[\d.]+),(-?[\d.]+)/.exec(args);
    return { tool, kind: 'drag', target: first ? { point: pt(first[1], first[2]) } : null };
  }
  if (cmd === 'gesture') {
    const preset = args.trim().split(/\s+/).find(w => !w.startsWith('-')) ?? '';
    const inside = flag(args, '--inside-id', '--inside-label');
    const kind = preset.startsWith('scroll') ? 'scroll' : /^swipe|two-finger-swipe/.test(preset) ? 'swipe' : /^(pinch|rotate)$/.test(preset) ? 'pinch'
      : preset === 'two-finger-hold' ? 'longpress' : /^(double-tap|two-finger-tap)$/.test(preset) ? 'tap' : 'other';
    return { tool, kind, target: inside !== null ? { selector: inside } : p ? { point: p } : ref !== null ? { ref } : null };
  }
  return null;
}
const AXE_VERBS = 'tap|touch|swipe|drag|draw|gesture';
const AXE_CMD = new RegExp(`^(${AXE_VERBS})\\b(.*)$`);
// `axe [--output json] <verb> ...`: AXe 2.x takes --output before the command
const AXE_CALL = new RegExp(`\\baxe\\s+(?:--output\\s+\\S+\\s+)?(${AXE_VERBS})\\b([^;&|]*)`, 'g');
export function axeTouches(command) {
  const out = [];
  const lines = command.split('\n');
  const batch = /\baxe\s+batch\b/.test(command);
  for (const line of lines) {
    for (const m of line.matchAll(AXE_CALL)) out.push(axeOne(m[1], m[2]));
    if (batch) {
      const m = AXE_CMD.exec(line.trim());
      if (m) out.push(axeOne(m[1], m[2]));
      // AXe 2.x: axe batch --step "touch ..." --step "sleep 0.6"
      for (const st of line.matchAll(/--step\s+(?:"([^"]*)"|'([^']*)')/g)) {
        const sm = AXE_CMD.exec((st[1] ?? st[2]).trim());
        if (sm) out.push(axeOne(sm[1], sm[2]));
      }
    }
  }
  // a touch held down, then a swipe from there, is one drag (the form Parallax's AXe fallback and R3's checks use)
  const merged = [];
  for (const g of out.filter(Boolean)) {
    if (g.kind === 'swipe' && merged.at(-1)?.kind === 'down') merged.splice(-1, 1, { ...g, kind: 'drag', target: merged.at(-1).target ?? g.target });
    else merged.push(g);
  }
  return merged.map(g => (g.kind === 'down' ? { ...g, kind: 'longpress' } : g));
}

/** The touches one tool call makes (none for a call that touches nothing). `screen`: the device's size in points, for Argent's fractions. */
export function touchesOf(call, screen = { width: 402, height: 874 }) {
  const [, server, tool] = /^mcp__([^_]+(?:-[^_]+)*)__(.+)$/.exec(call.name) ?? [];
  if (server === 'parallax') return parallax(tool, call.input, screen);
  if (server === 'agent-device') return agentDevice(tool, call.input);
  if (server === 'argent') return argent(tool, call.input, screen);
  if (call.name === 'Bash') return axeTouches(String(call.input?.command ?? ''));
  return [];
}

// What each tool says when a touch landed but nothing changed (plan 0042: "the tool itself said nothing changed").
const NOTHING_CHANGED = {
  parallax: /Screen: [^\n]*\bno change\b|No element appeared, disappeared or moved/,
  'agent-device': /settled after \d+ms: \+0 -0\b/,
};
export const failed = (call, tool) => call.error === true || (NOTHING_CHANGED[tool]?.test(call.resultText ?? '') ?? false);

/** Every touch in a run, in order, with its call's index and times, and whether it failed. */
export function touches(calls, screen) {
  return calls.flatMap((c, i) => touchesOf(c, screen).map(g => ({ ...g, call: i, t: c.t, tResult: c.tResult, failed: failed(c, g.tool) })));
}

const near = (a, b) => a && b && Math.hypot(a.x - b.x, a.y - b.y) <= REPEAT_PT;
const sameTarget = (a, b) => {
  if (!a || !b) return false;
  if (a.point && b.point) return near(a.point, b.point);
  const k = t => t.selector ?? t.ref ?? null;
  return k(a) !== null && k(a) === k(b);
};

// agent-device's refs, read from what its tools answered before the call: a snapshot or a diff line `@e7 [cell] "Desk lamp, ..."`, and
// its own echo of a press `Tapped @e4 (201, 160)`.
const REF_LINE = /(@e\d+(?:~s\d+)?)\s+\[[^\]]*\](?:\s+"([^"]*)")?/g;
function refLabels(calls, upTo) {
  const map = new Map();
  for (const c of calls.slice(0, upTo)) for (const m of (c.resultText ?? '').matchAll(REF_LINE)) if (m[2] !== undefined) map.set(m[1], m[2]);
  return map;
}
const ECHO = /^(?:Tapped|Pressed|Long pressed|Clicked)\s+@e\d+(?:~s\d+)?\s+\((-?[\d.]+),\s*(-?[\d.]+)\)/m;

/** One touch against the task's target: 'right', 'wrong' or 'unknown' (never 'right' when it cannot be resolved). */
export function judgeTarget(g, target, calls) {
  const inFrame = p => target.frames?.some(f => p.x >= f.x && p.x <= f.x + f.width && p.y >= f.y && p.y <= f.y + f.height);
  const names = [...(target.ids ?? []), ...(target.labels ?? [])];
  // amendment 2: a target may be a class of elements (G2's cart rows, G3's handles, G4's product rows): any id with its prefix is right
  const inClass = s => Boolean(target.idPrefix) && new RegExp(`(?:^|[^\\w/])${target.idPrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(s);
  const byName = s => (inClass(s) || names.some(n => s === n || s.includes(n)) ? 'right' : 'wrong');
  const t = g.target;
  if (!t) return 'unknown';
  if (t.point) return target.frames?.length ? (inFrame(t.point) ? 'right' : 'wrong') : 'unknown';
  if (t.selector) return byName(t.selector);
  // AXe 2.x's agent refs (`--ref e12`): their snapshot format is not read, so never resolved
  if (t.ref && g.tool === 'axe') return 'unknown';
  if (t.ref) {
    const echo = ECHO.exec(calls[g.call]?.resultText ?? '');
    if (echo && target.frames?.length) return inFrame({ x: Number(echo[1]), y: Number(echo[2]) }) ? 'right' : 'wrong';
    const label = refLabels(calls, g.call).get(t.ref.replace(/^@?/, '@'));
    return label === undefined ? 'unknown' : byName(label);
  }
  return 'unknown';
}

/**
 * The run's gesture numbers. `key.targets`: [{ kinds, ids, labels, frames }] the elements the task needs, frames read from the correct app
 * (R3.1). A repeat is a touch of the same kind on the same target (or from within 20 pt) as an earlier one, with no edit and no reload in between.
 */
export function gestureMetrics(text, key = {}, { screen } = {}) {
  const calls = callsWithResults(text);
  const all = touches(calls, screen);
  const gestures = all.filter(g => g.kind !== 'tap');
  const byKind = {};
  const byTool = {};
  for (const g of gestures) {
    byKind[g.kind] = (byKind[g.kind] ?? 0) + 1;
    byTool[g.tool] = (byTool[g.tool] ?? 0) + 1;
  }
  let window = [];
  let repeated = 0;
  let repeatsLanded = 0;
  let prev = -1;
  for (const g of all) {
    for (let i = prev + 1; i < g.call; i += 1) if (isEdit(calls[i]) || isDestructive(calls[i])) window = [];
    prev = g.call;
    const earlier = g.kind === 'tap' ? undefined : window.findLast(w => w.kind === g.kind && sameTarget(w.target, g.target));
    if (earlier) {
      g.repeatOf = all.indexOf(earlier);
      repeated += 1;
      if (!g.failed) repeatsLanded += 1;
    }
    window.push(g);
  }
  const wrongTarget = { right: 0, wrong: 0, unknown: 0 };
  for (const target of key.targets ?? []) for (const g of all) if (target.kinds.includes(g.kind)) wrongTarget[judgeTarget(g, target, calls)] += 1;
  return {
    gestureCalls: gestures.length,
    byKind,
    byTool,
    failedGestures: gestures.filter(g => g.failed).length,
    repeatedGestures: repeated,
    repeatsLanded,
    taps: all.length - gestures.length,
    wrongTarget,
    touches: all.map(({ tool, kind, target, to, t, tResult, failed: f, repeatOf }) => ({ tool, kind, target, ...(to ? { to } : {}), t, tResult, failed: f, ...(repeatOf !== undefined ? { repeatOf } : {}) })),
  };
}

/**
 * Amendment 1 (R3): repeats split by the screen recording, the same for every arm. A touch matching an earlier one (gestureMetrics' rule)
 * is "continued" when that earlier touch changed the screen (a list scrolled by swipes from one point), else "repeated" (the earlier one
 * failed or changed nothing, or there is no recording to tell). A repeat "landed" when it changed the screen itself. `changed[i]`: true,
 * false or null (unread) for touch i, from frames.mjs's unconfirmed().
 */
export function splitRepeats(touches, changed) {
  let repeated = 0;
  let continued = 0;
  let landed = 0;
  touches.forEach((g, i) => {
    if (g.repeatOf === undefined) return;
    const before = touches[g.repeatOf];
    if (!before.failed && changed[g.repeatOf] === true) continued += 1;
    else {
      repeated += 1;
      if (changed[i] === true) landed += 1;
    }
  });
  return { repeatedGestures: repeated, continuedGestures: continued, repeatsLanded: landed };
}

/** `changed[i]` for every touch from unconfirmed()'s answer: a failed touch changed nothing; a touch it did not read is null. */
export const changedFrom = (touches, unc) => touches.map((g, i) => {
  if (g.failed) return false;
  const p = unc?.per?.find(x => x.touch === i);
  return p && p.unconfirmed !== null ? !p.unconfirmed : null;
});
