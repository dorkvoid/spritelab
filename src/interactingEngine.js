import { clamp } from './utils.js';

/* =========================================================================
   SPRITELAB INTERACTING ENGINE (SCRIPTED NPC & OBJECT LOGIC)
   Pure compiler, condition matcher, placeholder resolver & visual helpers.
   Used both by the live world runtime (src/interactingRuntime.js) and the
   Pop-Out Interacting Studio Live Test Simulator (src/editor/interactingUI.js).
   ========================================================================= */

export const INTERACT_SOUND_NAMES = [
  'WET FART',
  'SQUEAKY TOOT',
  'DEEP BURP',
  'BOING',
  'BONK',
  'CLOWN HONK',
  'SLIDE WHISTLE',
  'SPLAT',
  'WOOD KNOCK',
  'GLASS BREAK',
  'DOOR CREAK',
  'WATER PLOP',
  'BIG SPLASH',
  'ANVIL CLANG',
  'CRUNCH',
  'THUNDER',
  'CAT MEOW',
  'DUCK QUACK',
  'BIRD CHIRP',
  'GHOST OOO',
  'MONSTER GROWL',
  'GUITAR PLUCK',
  'HARP CHORD',
  'MARIMBA',
  'WIND CHIME',
  'KICK DRUM',
  'SNARE DRUM',
  'CHIME',
  'PLONK',
  'COIN',
  'SPARKLE',
  'POP',
  'DOOR',
  'HEAL',
  'HURT',
  'VOICE'
];

export const INTERACT_RECIPES = [
  {
    id: 'friendly_npc',
    label: 'FRIENDLY NPC',
    desc: 'Random greetings, listens to "hi" / "bye", & tells a story.',
    tryHint: 'TRY IT: Click SPACE, or type "hi" or "story" in Test Chat!',
    solid: false,
    script: [
      '// Press Space or type in chat (T / Enter) nearby!',
      'Hello [name]! Nice day in [area], isn\'t it?',
      'A cozy spot here!  Feel free to look around.',
      'Hears hi or hello: Hey there, **friend**! /plays chime',
      'Hears story: Want to hear a quick secret? /plays voice',
      '- Hears yes or sure: Try wiring me to a door with \\/activates! /plays chime >',
      '- Hears no or bye: Alright, another time! >',
      '- Say "yes" or "no"!',
      'Hears bye: See you later, [name]! /plays pop'
    ].join('\n')
  },
  {
    id: 'vending',
    label: 'SODA VENDING',
    desc: 'Takes a coin (or Space) and lets you pick a treat from References.',
    tryHint: 'TRY IT: Click GIVE COIN below, then say "soda" or "surprise"!',
    solid: true,
    nonFlipping: true,
    script: [
      '// Link items in the REFS tab so /gives can hand them out!',
      '*INSERT COIN OR SAY MENU*',
      'Gets coin or hears menu: *CHOOSE SODA, CANDY, OR SURPRISE* /plays coin',
      '- Hears soda: *PLONK* Enjoy your **soda**! /plays plonk /gives soda >',
      '- Hears candy: *PLONK* Sweet choice! /plays plonk /gives candy >',
      '- Hears surprise: *WHIRR* /waits 1s  *PLONK* Mystery prize! /plays sparkle /gives soda or candy >',
      '- *SAY SODA, CANDY, OR SURPRISE*  {Maybe I should say "soda"}'
    ].join('\n')
  },
  {
    id: 'riddle_door',
    label: 'RIDDLE DOOR / WIRE',
    desc: 'Solid lock that answers a riddle, switches frame, & fires Blueprint wires.',
    tryHint: 'TRY IT: Click SPACE, then say "open" (and "close")!',
    solid: true,
    nonFlipping: true,
    script: [
      '// Wire this Interacting to a Door, Piston, or Camera in Blueprint mode!',
      'Isn\'t unlocked: Speak the magic word to pass...  {Hint: try saying "open"}',
      'Hears open or sesame and isn\'t unlocked: **Access granted!** /plays door /is unlocked /activates /frame 2',
      'Is unlocked: The way is open! /plays click',
      'Hears close and is unlocked: Locking back up! /plays switch /isn\'t unlocked /activates /frame 1'
    ].join('\n')
  },
  {
    id: 'quest_states',
    label: 'QUEST & STATES',
    desc: 'Remembers your player state (they are), heals you, & hands out rewards.',
    tryHint: 'TRY IT: Click SPACE, say "accept", then click SPACE again!',
    solid: false,
    script: [
      '// Type "mystates!" in chat to inspect your live player states.',
      'They aren\'t hero: Greetings traveler! Say "accept" to begin the quest.',
      'Hears accept and they aren\'t hero: Brave soul!  I dub thee **HERO**! /plays sparkle /they are hero /heals 100',
      'They are hero: Welcome back, **Hero** [name]! /plays chime',
      'Hears heal and they are hero: Restoring your hearts! /heals 100 /plays heal',
      'Hears reset: Very well, fresh start! /they aren\'t hero /plays pop'
    ].join('\n')
  },
  {
    id: 'coin_shop',
    label: 'COIN COUNTER',
    desc: 'Uses numeric counters (/+1 their coins) and checks >= 3 to buy.',
    tryHint: 'TRY IT: Say "mine" 3 times, then say "buy"!',
    solid: false,
    script: [
      '// Say "mine" to earn coins, "balance" to check, "buy" at 3+ coins!',
      'Say "mine" for coins or "buy" for a prize! (You have [value their coins])',
      'Hears mine: *CLINK* Found a coin! /+1 their coins /plays coin  You now have **[value their coins]**!',
      'Hears balance or coins: You own [value their coins] coins.',
      'Hears buy and their coins >= 3: Sold! Enjoy your boost! /-3 their coins /plays sparkle /heals 100',
      'Hears buy and their coins < 3: Need 3 coins! You only have [value their coins]. /plays error'
    ].join('\n')
  },
  {
    id: 'spring_trap',
    label: 'LAUNCH PAD / TRAP',
    desc: 'Auto-triggers when reached: launches you skyward with screen rumble.',
    tryHint: 'TRY IT: Click APPROACH, then click REACH to launch!',
    solid: false,
    nonFlipping: true,
    script: [
      '// Walk right over this block to trigger Reaches!',
      'Reaches: **WHOA!** /bumps 300 72 /rumbles 1.5 /plays bounce',
      'Approaches: Watch your step, [name]!'
    ].join('\n')
  },
  {
    id: 'radio_media',
    label: 'RADIO / AREA MUSIC',
    desc: 'Plays YouTube, Spotify & audio links across the whole area on arrival, or tuned via chat!',
    tryHint: 'TRY IT: Click ARRIVES to start area music, say "off", or paste a YouTube / Spotify URL in Test Chat!',
    solid: true,
    nonFlipping: true,
    script: [
      '// Plays automatically for the whole area when someone arrives (never restarts when walking around)!',
      'When someone arrives: /radio https://www.youtube.com/watch?v=B7QONhkLVtk /frame 2',
      '*RADIO* Say "station 1", "station 2", "off", or paste any YouTube / Spotify link!',
      'Hears http or youtu or spotify: *CLICK* Tuning in! /radio [heard] /frame 2',
      'Hears station 1 or ambient: *CLICK* Station 1 — Ambient Radio! /radio https://www.youtube.com/watch?v=B7QONhkLVtk /frame 2',
      'Hears station 2 or lofi: *CLICK* Station 2 — Lo-Fi Radio! /radio https://youtu.be/jfKfPfyJRdk /frame 2',
      'Hears off or stop or mute: *CLICK* Radio off. /stops /frame 1'
    ].join('\n')
  }
];

const ESC_MAP = {
  '#': '\uE001',
  '/': '\uE002',
  ':': '\uE003',
  '>': '\uE004',
  '@': '\uE005',
  '\\': '\uE006'
};
const UNESC_RE = /[\uE001-\uE006]/g;
const UNESC_REV = {
  '\uE001': '#',
  '\uE002': '/',
  '\uE003': ':',
  '\uE004': '>',
  '\uE005': '@',
  '\uE006': '\\'
};

function protectEscapes(str) {
  return str.replace(/\\([#/:>@\\])/g, (_, ch) => ESC_MAP[ch] || ch);
}

export function restoreEscapes(str) {
  if (!str) return '';
  return str.replace(UNESC_RE, ch => UNESC_REV[ch] || ch);
}

export function normalizeWordText(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[!?,.;:'"()[\]{}]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function stripScriptComments(raw) {
  const src = String(raw || '').replace(/\r\n/g, '\n');
  let out = '';
  let inBlock = false;
  let i = 0;
  while (i < src.length) {
    if (inBlock) {
      if (src[i] === '*' && src[i + 1] === '/') {
        inBlock = false;
        i += 2;
      } else {
        if (src[i] === '\n') out += '\n';
        i++;
      }
      continue;
    }
    if (src[i] === '/' && src[i + 1] === '*') {
      inBlock = true;
      i += 2;
      continue;
    }
    // Single-line comment // (skip URL ://)
    if (src[i] === '/' && src[i + 1] === '/' && (i === 0 || src[i - 1] !== ':')) {
      while (i < src.length && src[i] !== '\n') i++;
      continue;
    }
    out += src[i++];
  }
  return out;
}

function findConditionColon(line) {
  let inQuote = false;
  let sqDepth = 0;
  let braceDepth = 0;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      inQuote = !inQuote;
    } else if (!inQuote) {
      if (ch === '[') sqDepth++;
      else if (ch === ']' && sqDepth > 0) sqDepth--;
      else if (ch === '{') braceDepth++;
      else if (ch === '}' && braceDepth > 0) braceDepth--;
      else if (ch === ':' && sqDepth === 0 && braceDepth === 0) {
        // Ignore http:// or https://
        if (line[i + 1] === '/' && line[i + 2] === '/') continue;
        return i;
      }
    }
  }
  return -1;
}

const KNOWN_COND_START_RE = /^(?:when\s+)?(hears-notes|hears|gets|touches|touched|hits|sees|they|has|hasn't|hasnt|is|isn't|isnt|approaches|nears|reaches|reached|entered|enters|arrives?|arrived|viewed|someone|currently|not\s+currently|ends|in\s+|not\s+in\s+|activated|wired|their\s+|\[people\]|\[chance\b|\[editor\]|\[account\]|\[sitting\]|\[lying\])/i;

function looksLikeConditionHead(lhs) {
  const t = lhs.trim();
  if (!t) return false;
  if (KNOWN_COND_START_RE.test(t)) return true;
  if (/(<=|>=|==|!=|<|>)/.test(t)) return true;
  return false;
}

function parseQuotedOrWild(raw) {
  const t = raw.trim();
  if (!t) return { value: '', exact: false, any: true };
  if (t === '*') return { value: '*', exact: false, any: true };
  if (t.length >= 2 && t[0] === '"' && t[t.length - 1] === '"') {
    return { value: t.slice(1, -1).trim(), exact: true, any: false };
  }
  return { value: t, exact: false, any: false };
}

function parseSinglePredicate(rawAtom, inheritedVerb = null) {
  const s = rawAtom.trim().replace(/^when\s+/i, '').trim();
  if (!s) return null;

  // Numeric comparison: e.g. "their coins >= 10", "coins < 5", "[people] >= 2"
  const cmpM = s.match(/^(.+?)\s*(<=|>=|==|!=|<|>)\s*(.+)$/);
  if (cmpM) {
    const lhs = cmpM[1].trim();
    const op = cmpM[2];
    const rhs = cmpM[3].trim();
    let scope = 'self';
    let varName = lhs.toLowerCase();
    if (/^\[people\]$/i.test(lhs)) {
      scope = 'builtin';
      varName = 'people';
    } else if (/^their\s+/i.test(lhs)) {
      scope = 'player';
      varName = lhs.replace(/^their\s+/i, '').trim().toLowerCase();
    }
    return { kind: 'compare', scope, varName, op, rhs, isEvent: false };
  }

  // HEARS-NOTES <note sequence> (playable Instrument puzzle trigger)
  let m = s.match(/^hears-notes(?:\s+([\s\S]*))?$/i);
  if (m) {
    const q = parseQuotedOrWild(m[1] || '');
    return {
      kind: 'hears-notes',
      value: q.value,
      exact: q.exact,
      any: q.any,
      isEvent: true,
      verb: 'hears-notes'
    };
  }

  // HEARS [@target] [phrase]
  m = s.match(/^hears(?:\s+([\s\S]*))?$/i);
  if (m) {
    let rest = (m[1] || '').trim();
    let peer = null;
    if (rest.startsWith('@')) {
      const pm = rest.match(/^@(?:"([^"]+)"|(\S+))(?:\s+([\s\S]*))?$/);
      if (pm) {
        peer = (pm[1] || pm[2] || '').trim().toLowerCase();
        rest = (pm[3] || '').trim();
      }
    }
    const q = parseQuotedOrWild(rest);
    // Short words act as exact word matches so "this"/"they"/"know" don't falsely trigger "hi"/"hey"/"no"
    const lowVal = q.value.toLowerCase();
    const exactWord = !q.any && (lowVal === 'hi' || lowVal === 'hey' || lowVal === 'no' || lowVal === 'yo');
    return {
      kind: 'hears',
      peer,
      value: q.value,
      exact: q.exact,
      exactWord,
      any: q.any,
      isEvent: true,
      verb: 'hears'
    };
  }

  // GETS [item]
  m = s.match(/^gets(?:\s+([\s\S]*))?$/i);
  if (m) {
    const q = parseQuotedOrWild(m[1] || '');
    return { kind: 'gets', value: q.value, exact: q.exact, any: q.any, isEvent: true, verb: 'gets' };
  }

  // TOUCHES / TOUCHED [item]
  m = s.match(/^touch(?:es|ed)(?:\s+([\s\S]*))?$/i);
  if (m) {
    const q = parseQuotedOrWild(m[1] || '');
    return { kind: 'touches', value: q.value, exact: q.exact, any: q.any, isEvent: true, verb: 'touches' };
  }

  // HITS [item]
  m = s.match(/^hits(?:\s+([\s\S]*))?$/i);
  if (m) {
    const q = parseQuotedOrWild(m[1] || '');
    return { kind: 'hits', value: q.value, exact: q.exact, any: q.any, isEvent: true, verb: 'hits' };
  }

  // SEES [@peer] <action>
  m = s.match(/^sees(?:\s+([\s\S]*))?$/i);
  if (m) {
    const rest = (m[1] || '').trim();
    if (rest.startsWith('@')) {
      const pm = rest.match(/^@(?:"([^"]+)"|(\S+))(?:\s+([\s\S]*))?$/);
      if (pm) {
        const peer = (pm[1] || pm[2] || '').trim().toLowerCase();
        const act = (pm[3] || '').trim().toLowerCase();
        return { kind: 'sees-peer', peer, action: act, isEvent: true, verb: 'sees' };
      }
    }
    const q = parseQuotedOrWild(rest);
    return { kind: 'sees', value: q.value, exact: q.exact, any: q.any, isEvent: true, verb: 'sees' };
  }

  // Spatial & area triggers
  if (/^approaches$/i.test(s)) return { kind: 'approaches', isEvent: true };
  if (/^nears$/i.test(s)) return { kind: 'nears', isEvent: true };
  if (/^reach(?:es|ed)$/i.test(s)) return { kind: 'reaches', isEvent: true };
  if (/^enter(?:ed|s)$/i.test(s)) return { kind: 'entered', isEvent: true };
  if (/^arriv(?:es|ed|e)$/i.test(s)) return { kind: 'someone', sub: 'arrives', value: '', exact: false, any: true, isEvent: true };
  if (/^viewed$/i.test(s)) return { kind: 'viewed', isEvent: true };
  if (/^(?:activated|wired)$/i.test(s)) return { kind: 'activated', isEvent: true };

  // ENDS <dynamic or motion>
  m = s.match(/^ends\s+([\s\S]+)$/i);
  if (m) {
    const q = parseQuotedOrWild(m[1]);
    return { kind: 'ends', value: q.value, exact: q.exact, any: q.any, isEvent: true };
  }

  // SOMEONE <verb> [arg]
  m = s.match(/^someone\s+([\s\S]+)$/i);
  if (m) {
    const rest = m[1].trim();
    const multiVerbs = [
      { re: /^at\s+countdown\s+(\d+)$/i, ev: 'at-countdown' },
      { re: /^finishes\s+countdown$/i, ev: 'finishes-countdown' },
      { re: /^sits\s+on(?:\s+([\s\S]*))?$/i, ev: 'sits-on' },
      { re: /^lies\s+on(?:\s+([\s\S]*))?$/i, ev: 'lies-on' },
      { re: /^hard\s+lands\s+on(?:\s+([\s\S]*))?$/i, ev: 'hard-lands' }
    ];
    for (const mv of multiVerbs) {
      const mm = rest.match(mv.re);
      if (mm) {
        const q = parseQuotedOrWild(mm[1] || '');
        return { kind: 'someone', sub: mv.ev, value: q.value, exact: q.exact, any: q.any, isEvent: true };
      }
    }
    const sm = rest.match(/^(\S+)(?:\s+([\s\S]*))?$/);
    if (sm) {
      let sv = sm[1].toLowerCase();
      // Normalize area arrival synonyms ("someone arrives", "someone arrived", "someone enters", "someone entered")
      if (sv === 'arrive' || sv === 'arrived' || sv === 'enters' || sv === 'enter' || sv === 'entered') {
        sv = 'arrives';
      }
      const q = parseQuotedOrWild(sm[2] || '');
      return { kind: 'someone', sub: sv, value: q.value, exact: q.exact, any: q.any, isEvent: true };
    }
  }

  // CURRENTLY / NOT CURRENTLY <name>
  m = s.match(/^(not\s+)?currently\s+([\s\S]+)$/i);
  if (m) {
    const neg = Boolean(m[1]);
    const q = parseQuotedOrWild(m[2]);
    return { kind: 'currently', neg, value: q.value, exact: q.exact, any: q.any, isEvent: false };
  }

  // IN / NOT IN <area>
  m = s.match(/^(not\s+)?in\s+([\s\S]+)$/i);
  if (m) {
    const neg = Boolean(m[1]);
    const q = parseQuotedOrWild(m[2]);
    return { kind: 'in-area', neg, value: q.value, exact: q.exact, any: q.any, isEvent: false };
  }

  // THEY ... (player state, gear, possession, movement, or verb synonym for SEES)
  m = s.match(/^they\s+([\s\S]+)$/i);
  if (m) {
    const rest = m[1].trim();
    let tm;
    if ((tm = rest.match(/^(are|aren't|arent)\s+([\s\S]+)$/i))) {
      const neg = tm[1].toLowerCase() !== 'are';
      return { kind: 'they-are', neg, state: tm[2].trim().toLowerCase(), isEvent: false, verb: neg ? "they aren't" : 'they are' };
    }
    if ((tm = rest.match(/^(don't\s+|dont\s+)?(hold|wear|mount|embody|possess)\s+([\s\S]+)$/i))) {
      const neg = Boolean(tm[1]);
      const slot = tm[2].toLowerCase();
      const q = parseQuotedOrWild(tm[3]);
      return { kind: 'they-gear', slot, neg, value: q.value, exact: q.exact, any: q.any, isEvent: false };
    }
    if ((tm = rest.match(/^(don't\s+|dont\s+)?have\s+attached\s+([\s\S]+)$/i))) {
      const neg = Boolean(tm[1]);
      const q = parseQuotedOrWild(tm[2]);
      return { kind: 'they-gear', slot: 'attached', neg, value: q.value, exact: q.exact, any: q.any, isEvent: false };
    }
    if ((tm = rest.match(/^move\s+(left|right|up|down)$/i))) {
      return { kind: 'they-move', dir: tm[1].toLowerCase(), isEvent: false };
    }
    // Otherwise "They <verb>" is synonymous with "Sees <verb>"!
    const q = parseQuotedOrWild(rest);
    return { kind: 'sees', value: q.value, exact: q.exact, any: q.any, isEvent: true, verb: 'sees' };
  }

  // HAS / HASN'T <item>
  m = s.match(/^(has|hasn't|hasnt)\s+([\s\S]+)$/i);
  if (m) {
    const neg = m[1].toLowerCase() !== 'has';
    const q = parseQuotedOrWild(m[2]);
    return { kind: 'has', neg, value: q.value, exact: q.exact, any: q.any, isEvent: false, verb: neg ? "hasn't" : 'has' };
  }

  // IS / ISN'T <state or [builtin]>
  m = s.match(/^(is|isn't|isnt)\s+([\s\S]+)$/i);
  if (m) {
    const neg = m[1].toLowerCase() !== 'is';
    const arg = m[2].trim();
    const cm = arg.match(/^\[chance\s+(\d+(?:\.\d+)?)\]$/i);
    if (cm) return { kind: 'chance', neg, pct: clamp(Number(cm[1]) || 0, 0, 100), isEvent: false };
    if (/^\[sitting\]$/i.test(arg)) return { kind: 'builtin-flag', flag: 'sitting', neg, isEvent: false };
    if (/^\[lying\]$/i.test(arg)) return { kind: 'builtin-flag', flag: 'lying', neg, isEvent: false };
    if (/^\[editor\]$/i.test(arg)) return { kind: 'builtin-flag', flag: 'editor', neg, isEvent: false };
    if (/^\[account\]$/i.test(arg)) return { kind: 'builtin-flag', flag: 'account', neg, isEvent: false };
    return { kind: 'is', neg, state: arg.toLowerCase(), isEvent: false, verb: neg ? "isn't" : 'is' };
  }

  // Inherited verb shorthand: e.g. "Hears clock or time", "Gets apple or orange", "Has salt and sugar"
  if (inheritedVerb) {
    return parseSinglePredicate(`${inheritedVerb} ${s}`, null);
  }

  return null;
}

function splitOutsideQuotes(str, sepRe) {
  const parts = [];
  let buf = '';
  let inQuote = false;
  let i = 0;
  while (i < str.length) {
    if (str[i] === '"') {
      inQuote = !inQuote;
      buf += str[i++];
      continue;
    }
    if (!inQuote) {
      const slice = str.slice(i);
      const m = slice.match(sepRe);
      if (m && m.index === 0) {
        parts.push(buf.trim());
        buf = '';
        i += m[0].length;
        continue;
      }
    }
    buf += str[i++];
  }
  if (buf.trim()) parts.push(buf.trim());
  return parts;
}

function parseConditionExpr(raw) {
  const trimmed = raw.trim();
  if (!trimmed) return { branches: [], hasEvent: false, error: null };

  // Split top-level -or- first, then -and-
  const topOrParts = splitOutsideQuotes(trimmed, /^\s+-or-\s+/i);
  const branches = [];
  let hasEvent = false;

  for (const orChunk of topOrParts) {
    const midAndParts = splitOutsideQuotes(orChunk, /^\s+-and-\s+/i);
    const andGroups = [];

    for (const andChunk of midAndParts) {
      // Within each chunk, split by ` and `, remembering the leading verb for `or` lists
      const subAndParts = splitOutsideQuotes(andChunk, /^\s+and\s+/i);
      let lastVerb = null;
      for (const piece of subAndParts) {
        const subOrParts = splitOutsideQuotes(piece, /^\s+or\s+/i);
        const orAtoms = [];
        for (let k = 0; k < subOrParts.length; k++) {
          const pred = parseSinglePredicate(subOrParts[k], k > 0 ? lastVerb : (subAndParts.length > 1 ? lastVerb : null));
          if (!pred) {
            return { branches: [], hasEvent: false, error: `Unknown condition "${subOrParts[k]}"` };
          }
          if (pred.verb) lastVerb = pred.verb;
          if (pred.isEvent) hasEvent = true;
          orAtoms.push(pred);
        }
        andGroups.push(orAtoms); // Every andGroup must have >= 1 matching atom in orAtoms
      }
    }
    branches.push(andGroups); // Any branch matching satisfies the expression
  }

  return { branches, hasEvent, error: null };
}

function parseSlashCommand(rawCmd) {
  const s = rawCmd.trim();
  if (!s) return null;

  // Math number actions: /+1 coins, /-3 their coins, /*2 x, /:2 x, /=10 their gold, /=[number 1 6] dice
  let m = s.match(/^([+\-*/=])(\[[^\]]+\]|-?\d+(?:\.\d+)?)\s+(?:(effects-free)\s+)?(?:(their)\s+)?([\s\S]+)$/i);
  if (m) {
    return {
      type: 'math',
      op: m[1],
      rhs: m[2].trim(),
      effectsFree: Boolean(m[3]),
      scope: m[4] ? 'player' : 'self',
      varName: m[5].trim().toLowerCase()
    };
  }

  // /limits [their] <name> <min> <max> [auto-disappears]
  m = s.match(/^limits?\s+(?:(their)\s+)?(.+?)\s+(-?\d+)\s+(-?\d+)(?:\s+(auto-disappears))?$/i);
  if (m) {
    return {
      type: 'limits',
      scope: m[1] ? 'player' : 'self',
      varName: m[2].trim().toLowerCase(),
      min: parseInt(m[3], 10),
      max: parseInt(m[4], 10),
      autoDisappears: Boolean(m[5])
    };
  }

  // /waits <sec>[s]
  m = s.match(/^waits?\s+(\d+(?:\.\d+)?)s?$/i);
  if (m) {
    return { type: 'wait', seconds: clamp(parseFloat(m[1]) || 1, 0.25, 60) };
  }

  // /gives [audio-free] <item1 or item2 ...>
  m = s.match(/^gives?\s+(?:(audio-free)\s+)?([\s\S]+)$/i);
  if (m) {
    const pool = m[2].split(/\s+or\s+/i).map(x => x.trim()).filter(Boolean);
    return { type: 'gives', silent: Boolean(m[1]), items: pool };
  }

  // /removes <slot|*>
  m = s.match(/^removes?\s+([\s\S]+)$/i);
  if (m) {
    return { type: 'removes', target: m[1].trim().toLowerCase() };
  }

  // /radio, /music, /song <url-or-track> (compact Radio audio bar) & /watch <url> (expanded video view)
  m = s.match(/^(?:radio|music|song)\s+([\s\S]+)$/i);
  if (m) {
    return { type: 'plays', sound: m[1].trim(), mediaMode: 'radio' };
  }
  m = s.match(/^watch\s+([\s\S]+)$/i);
  if (m) {
    return { type: 'plays', sound: m[1].trim(), mediaMode: 'video' };
  }

  // /plays [radio|audio|video] <sound-or-url>
  m = s.match(/^plays?\s+([\s\S]+)$/i);
  if (m) {
    let rawTarget = m[1].trim();
    let mediaMode = 'auto';
    if (/^(?:radio|audio)\s+\S+/i.test(rawTarget)) {
      mediaMode = 'radio';
      rawTarget = rawTarget.replace(/^(?:radio|audio)\s+/i, '').trim();
    } else if (/^video\s+\S+/i.test(rawTarget)) {
      mediaMode = 'video';
      rawTarget = rawTarget.replace(/^video\s+/i, '').trim();
    }
    return { type: 'plays', sound: rawTarget, mediaMode };
  }

  // /stops [music|media|radio]
  if (/^stops?(?:\s+(?:music|media|radio|video|audio))?$/i.test(s)) return { type: 'stops' };

  // /activates
  if (/^activates?$/i.test(s)) return { type: 'activates' };

  // /frame <n> or /next
  m = s.match(/^frames?\s+(\d+)$/i);
  if (m) return { type: 'frame', index: Math.max(1, parseInt(m[1], 10)) - 1 };
  if (/^next$/i.test(s)) return { type: 'frame-next' };

  // /bumps [absolute] <deg> <force>
  m = s.match(/^bumps?\s+(?:(absolute)\s+)?(-?\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)$/i);
  if (m) {
    return {
      type: 'bumps',
      absolute: Boolean(m[1]),
      deg: Number(m[2]) || 0,
      force: clamp(Number(m[3]) || 0, 0, 100)
    };
  }

  // /transports here OR /transports <deg> <dist>
  if (/^transports?\s+here$/i.test(s)) {
    return { type: 'transports', here: true };
  }
  m = s.match(/^transports?\s+(-?\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)$/i);
  if (m) {
    return {
      type: 'transports',
      here: false,
      deg: Number(m[1]) || 0,
      dist: clamp(Number(m[2]) || 0, 0, 100)
    };
  }

  // /throws <deg> <force> <item> [, ...]
  m = s.match(/^throws?\s+([\s\S]+)$/i);
  if (m) {
    const entries = m[1].split(',').slice(0, 10).map(part => {
      const tm = part.trim().match(/^(-?\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)\s+([\s\S]+)$/);
      if (!tm) return null;
      return {
        deg: Number(tm[1]) || 0,
        force: clamp(Number(tm[2]) || 20, 0, 100),
        item: tm[3].trim()
      };
    }).filter(Boolean);
    if (entries.length > 0) return { type: 'throws', entries };
  }

  // /rumbles <sec>
  m = s.match(/^rumbles?\s+(\d+(?:\.\d+)?)$/i);
  if (m) return { type: 'rumbles', seconds: clamp(Number(m[1]) || 1, 0.5, 15) };

  // /harms <1-100> / /heals <1-100>
  m = s.match(/^harms?\s+(\d+(?:\.\d+)?)$/i);
  if (m) return { type: 'harms', amount: clamp(Number(m[1]) || 10, 1, 100) };
  m = s.match(/^heals?\s+(\d+(?:\.\d+)?)$/i);
  if (m) return { type: 'heals', amount: clamp(Number(m[1]) || 20, 1, 100) };

  // /shows [only-holder-page N] <ref>
  m = s.match(/^shows?\s+(?:only-holder-page\s+(\d+)\s+)?([\s\S]+)$/i);
  if (m) return { type: 'shows', page: m[1] ? Math.max(1, parseInt(m[1], 10)) : null, target: m[2].trim() };

  // /timer, /countdown [invisible] <N|+N|-N>, /clears countdown
  if (/^timer$/i.test(s)) return { type: 'timer' };
  if (/^clears?\s+countdown$/i.test(s)) return { type: 'clear-countdown' };
  m = s.match(/^countdown\s+(?:(invisible)\s+)?([+-]?)(\d+)$/i);
  if (m) {
    return {
      type: 'countdown',
      invisible: Boolean(m[1]),
      mode: m[2] || 'set',
      seconds: clamp(parseInt(m[3], 10) || 5, 1, 300)
    };
  }

  // /places [audio-free] [visual-free] <sec>s <item dx dy, ...>
  m = s.match(/^places?\s+([\s\S]+)$/i);
  if (m) {
    let rest = m[1].trim();
    let audioFree = false;
    let visualFree = false;
    while (/^(audio-free|visual-free)\b/i.test(rest)) {
      if (/^audio-free\b/i.test(rest)) {
        audioFree = true;
        rest = rest.replace(/^audio-free\s*/i, '');
      } else {
        visualFree = true;
        rest = rest.replace(/^visual-free\s*/i, '');
      }
    }
    const sm = rest.match(/^(\d+(?:\.\d+)?)s?\s+([\s\S]+)$/i);
    if (sm) {
      const duration = clamp(parseFloat(sm[1]) || 3, 1, 15);
      const specs = [];
      let lastItem = '';
      for (const chunk of sm[2].split(',')) {
        const c = chunk.trim();
        let pm = c.match(/^(.+?)\s+(-?\d+)\s+(-?\d+)$/);
        if (pm) {
          lastItem = pm[1].trim();
          specs.push({
            item: lastItem,
            dx: clamp(parseInt(pm[2], 10), -20, 20),
            dy: clamp(parseInt(pm[3], 10), -20, 20)
          });
        } else if (lastItem && (pm = c.match(/^(-?\d+)\s+(-?\d+)$/))) {
          specs.push({
            item: lastItem,
            dx: clamp(parseInt(pm[1], 10), -20, 20),
            dy: clamp(parseInt(pm[2], 10), -20, 20)
          });
        }
      }
      if (specs.length > 0) {
        return { type: 'places', duration, audioFree, visualFree, specs };
      }
    }
  }

  // /font [once] <name>
  m = s.match(/^font\s+(?:(once)\s+)?(\S+)$/i);
  if (m) return { type: 'font', once: Boolean(m[1]), font: m[2].trim().toUpperCase() };

  // /sets spawnpoint
  if (/^sets?\s+spawnpoint$/i.test(s)) return { type: 'set-spawnpoint' };

  // /they ...
  m = s.match(/^they\s+([\s\S]+)$/i);
  if (m) {
    const rest = m[1].trim();
    let tm;
    if ((tm = rest.match(/^(are|aren't|arent)\s+([\s\S]+)$/i))) {
      return { type: 'they-are', set: tm[1].toLowerCase() === 'are', state: tm[2].trim().toLowerCase() };
    }
    if ((tm = rest.match(/^(don't\s+|dont\s+)?possess\s+([\s\S]+)$/i))) {
      return { type: 'they-possess', set: !tm[1], item: tm[2].trim() };
    }
    if (/^don't\s+auto-heal$|^dont\s+auto-heal$/i.test(rest)) return { type: 'auto-heal', enabled: false };
    if (/^auto-heal$/i.test(rest)) return { type: 'auto-heal', enabled: true };
    if (/^focus\s+here$/i.test(rest)) return { type: 'focus', enabled: true };
    if (/^don't\s+focus\s+here$|^dont\s+focus\s+here$/i.test(rest)) return { type: 'focus', enabled: false };
    if (/^can't\s+drown$|^cant\s+drown$/i.test(rest)) return { type: 'cant-drown', enabled: true };
    if (/^can\s+drown$/i.test(rest)) return { type: 'cant-drown', enabled: false };
    // Otherwise trigger a player Body Motion: /they <motion>
    return { type: 'they-motion', motion: rest };
  }

  // /_is, /_isn't, /is, /isn't, /hasn't
  m = s.match(/^(_?is|_?isn't|_?isnt)\s+([\s\S]+)$/i);
  if (m) {
    const kw = m[1].toLowerCase();
    const set = kw === 'is' || kw === '_is';
    return { type: 'set-state', set, personal: kw.startsWith('_'), state: m[2].trim().toLowerCase() };
  }
  m = s.match(/^(hasn't|hasnt)\s+([\s\S]+)$/i);
  if (m) {
    return { type: 'clear-has', item: m[2].trim().toLowerCase() };
  }

  // /to <world/area>
  m = s.match(/^to\s+([\s\S]+)$/i);
  if (m) return { type: 'to-area', target: m[1].trim() };

  // Fallback: trigger referenced Dynamic / Interacting Motion & emit @peer signal!
  return { type: 'trigger-motion', name: s };
}

function parseResponseBody(rawBody) {
  let body = rawBody.trim();
  let jump = null;

  // Check trailing jump `>` or `> markerName`
  const jumpM = body.match(/(?:^|\s)>(?:\s*([^\s/>]+))?\s*$/);
  if (jumpM) {
    const target = (jumpM[1] || '').trim().toLowerCase();
    jump = target ? { type: 'marker', target } : { type: 'toggle' };
    body = body.slice(0, jumpM.index).trim();
  }

  // Double space separates sequential timed steps
  const rawSegs = body ? body.split(/ {2,}/) : [];
  const segments = [];

  for (let i = 0; i < rawSegs.length; i++) {
    const seg = rawSegs[i].trim();
    if (!seg) continue;

    // Extract slash commands outside quotes/URLs
    const slashIdxList = [];
    for (let j = 0; j < seg.length; j++) {
      if (seg[j] === '/') {
        // Ignore URL `://` or `//`
        if (j > 0 && seg[j - 1] === ':') continue;
        if (j > 0 && seg[j - 1] === '/') continue;
        if (j + 1 < seg.length && seg[j + 1] === '/') continue;
        // Command starts at beginning of segment OR after whitespace
        if (j === 0 || /\s/.test(seg[j - 1])) {
          slashIdxList.push(j);
        }
      }
    }

    let textPart = slashIdxList.length > 0 ? seg.slice(0, slashIdxList[0]).trim() : seg;
    const actions = [];
    let waitSec = null;

    for (let k = 0; k < slashIdxList.length; k++) {
      const start = slashIdxList[k] + 1;
      const end = k + 1 < slashIdxList.length ? slashIdxList[k + 1] : seg.length;
      const cmdRaw = restoreEscapes(seg.slice(start, end)).trim();
      const parsed = parseSlashCommand(cmdRaw);
      if (parsed) {
        if (parsed.type === 'wait') {
          waitSec = parsed.seconds;
        } else {
          actions.push(parsed);
        }
      }
    }

    let thought = false;
    textPart = restoreEscapes(textPart).trim();
    if (textPart.startsWith('{') && textPart.endsWith('}') && textPart.length >= 2) {
      thought = true;
      textPart = textPart.slice(1, -1).trim();
    }

    segments.push({
      text: textPart,
      thought,
      actions,
      delayAfter: waitSec !== null ? waitSec : 2.0
    });
  }

  return { segments, jump };
}

/* =========================================================================
   COMPILE INTERACTING SCRIPT INTO CONTEXT TREE
   ========================================================================= */
export function compileInteractingProgram(rawScript) {
  const cleaned = stripScriptComments(rawScript);
  const rawLines = cleaned.split('\n');
  const contexts = {
    __global__: []
  };
  const markers = {}; // markerName -> { contextId, introRule }
  const errors = [];
  const allRules = [];

  let activeParentCtxId = null;
  let ruleSeq = 0;

  for (let lineIdx = 0; lineIdx < rawLines.length; lineIdx++) {
    const rawLine = rawLines[lineIdx];
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    const line = protectEscapes(trimmed);
    const isChild = line.startsWith('-');

    if (isChild) {
      if (!activeParentCtxId) {
        errors.push(`Line ${lineIdx + 1}: Context line "-" has no parent line or #Marker above it.`);
        continue;
      }
      const subBody = line.slice(1).trim();
      if (!subBody) continue;
      const rule = compileRuleLine(subBody, lineIdx, activeParentCtxId, ++ruleSeq, errors);
      if (rule) {
        contexts[activeParentCtxId].push(rule);
        allRules.push(rule);
      }
      continue;
    }

    // Check for #Marker header
    if (line.startsWith('#')) {
      const mm = line.match(/^#([^\s:]+)(?:\s+([\s\S]*))?$/);
      if (!mm) {
        errors.push(`Line ${lineIdx + 1}: Invalid #Marker syntax.`);
        continue;
      }
      const markerName = restoreEscapes(mm[1]).trim().toLowerCase();
      const ctxId = `marker:${markerName}`;
      if (!contexts[ctxId]) contexts[ctxId] = [];
      activeParentCtxId = ctxId;

      const rest = (mm[2] || '').trim();
      let introRule = null;
      if (rest) {
        introRule = compileRuleLine(rest, lineIdx, ctxId, ++ruleSeq, errors, markerName);
        if (introRule) {
          introRule.isMarkerIntro = true;
          introRule.childContextId = ctxId;
          allRules.push(introRule);
        }
      }
      markers[markerName] = { name: markerName, contextId: ctxId, introRule, lineIdx };
      continue;
    }

    // Global-level line (may become parent of following `- ` context lines)
    const rule = compileRuleLine(line, lineIdx, '__global__', ++ruleSeq, errors);
    if (rule) {
      const childCtxId = `ctx_${rule.id}`;
      rule.childContextId = childCtxId;
      contexts[childCtxId] = [];
      activeParentCtxId = childCtxId;
      contexts.__global__.push(rule);
      allRules.push(rule);
    }
  }

  // Prune empty child contexts so we know which parent rules actually own sub-contexts
  let contextCount = 0;
  for (let i = 0; i < allRules.length; i++) {
    const r = allRules[i];
    if (r.childContextId && !r.isMarkerIntro) {
      const list = contexts[r.childContextId];
      if (!list || list.length === 0) {
        delete contexts[r.childContextId];
        r.childContextId = null;
      } else {
        contextCount++;
      }
    }
  }

  let usesManualFrames = false;
  for (let i = 0; i < allRules.length && !usesManualFrames; i++) {
    const segs = allRules[i].segments || [];
    for (let j = 0; j < segs.length && !usesManualFrames; j++) {
      const acts = segs[j].actions || [];
      for (let k = 0; k < acts.length; k++) {
        if (acts[k].type === 'frame' || acts[k].type === 'frame-next') {
          usesManualFrames = true;
          break;
        }
      }
    }
  }

  return {
    source: String(rawScript || ''),
    contexts,
    markers,
    allRules,
    errors,
    ruleCount: allRules.length,
    contextCount,
    markerCount: Object.keys(markers).length,
    usesManualFrames,
    hasArrivesTrigger: allRules.some(r => r.triggers.has('someone:arrives')),
    hasSpatialTriggers: allRules.some(r => r.triggers.has('approaches') || r.triggers.has('nears') || r.triggers.has('reaches') || r.triggers.has('entered') || r.triggers.has('viewed')),
    hasHears: allRules.some(r => r.triggers.has('hears') || r.triggers.has('someone:says') || r.triggers.has('someone:shouts'))
  };
}

function collectTriggerKinds(cond) {
  const set = new Set();
  for (const branch of cond.branches) {
    for (const orGroup of branch) {
      for (const atom of orGroup) {
        if (atom.isEvent) {
          if (atom.kind === 'someone') set.add(`someone:${atom.sub}`);
          else set.add(atom.kind);
        }
      }
    }
  }
  return set;
}

function compileRuleLine(protectedLine, lineIdx, contextId, id, errors, markerLabel = null) {
  const colonIdx = findConditionColon(protectedLine);
  let cond = { branches: [], hasEvent: false, error: null };
  let bodyStr = protectedLine;
  let condRaw = '';

  if (colonIdx > 0) {
    const lhs = restoreEscapes(protectedLine.slice(0, colonIdx)).trim();
    if (looksLikeConditionHead(lhs)) {
      condRaw = lhs;
      cond = parseConditionExpr(lhs);
      if (cond.error) {
        errors.push(`Line ${lineIdx + 1}: ${cond.error}`);
      }
      bodyStr = protectedLine.slice(colonIdx + 1).trim();
    }
  } else {
    // Gracefully support colon-less event syntax like "When someone arrives /radio https://..." or "When someone arrives, https://..."
    const noColonM = protectedLine.match(
      /^((?:when\s+)?(?:someone\s+(?:arrives?|arrived|enters?|entered)|arrives?|approaches|nears|reaches|touches|touched))\s*(?:,\s*(?:then\s+)?|\bthen\s+|(?=\/|https?:\/\/|spotify:|(?:www\.|m\.|music\.)?youtube\.com\/|youtu\.be\/|open\.spotify\.com\/))([\s\S]+)$/i
    );
    if (noColonM) {
      const lhs = restoreEscapes(noColonM[1]).trim();
      condRaw = lhs;
      cond = parseConditionExpr(lhs);
      if (cond.error) {
        errors.push(`Line ${lineIdx + 1}: ${cond.error}`);
      }
      bodyStr = noColonM[2].trim();
    }
  }

  // Strip optional leading "then " when followed directly by a slash command or media URL
  if (condRaw && /^then\s+(?:\/|https?:\/\/|spotify:|(?:www\.|m\.|music\.)?youtube\.com\/|youtu\.be\/|open\.spotify\.com\/)/i.test(bodyStr)) {
    bodyStr = bodyStr.replace(/^then\s+/i, '').trim();
  }

  const parsedBody = parseResponseBody(bodyStr);
  const triggers = collectTriggerKinds(cond);

  return {
    id,
    lineIdx,
    contextId,
    markerLabel,
    condRaw,
    cond,
    hasEvent: cond.hasEvent,
    triggers,
    segments: parsedBody.segments,
    jump: parsedBody.jump,
    childContextId: null,
    isMarkerIntro: false
  };
}

/* =========================================================================
   TEXT MATCHING & PLACEHOLDER RESOLUTION
   ========================================================================= */
function matchesTextNeedle(haystackRaw, needleRaw, exact = false, exactWord = false) {
  const hay = normalizeWordText(haystackRaw);
  const ned = normalizeWordText(needleRaw);
  if (!ned) return true;
  if (exact) return hay === ned;
  if (exactWord) {
    const re = new RegExp(`(?:^|\\s)${escapeRegExp(ned)}(?:$|\\s)`, 'i');
    return re.test(hay);
  }
  return hay.includes(ned);
}

export function createInteractingMemory() {
  return {
    contextId: '__global__',
    states: new Set(),
    has: new Set(),
    numbers: Object.create(null),
    limits: Object.create(null),
    lastRuleId: -1,
    lastHeard: '',
    lastReceived: '',
    timerStart: null,
    font: null,
    activeDynamic: null, // { id, name, startTime, duration, replaces }
    activatedWire: false,
    wirePulseUntil: 0,
    queue: [], // [{ dueAt, text, thought, actions, fontOverride }]
    // Spatial edge-trigger flags
    wasApproach: false,
    wasNear: false,
    wasReach: false,
    wasArrived: false,
    standStillTime: 0,
    viewedFired: false
  };
}

export function getNumericVar(memory, worldCtx, scope, varName) {
  if (scope === 'builtin') {
    if (varName === 'people') return 1;
    return 0;
  }
  const key = String(varName || '').toLowerCase();
  if (scope === 'player') {
    return Number((worldCtx.playerNumbers && worldCtx.playerNumbers[key]) || 0);
  }
  return Number((memory.numbers && memory.numbers[key]) || 0);
}

export function resolveTextPlaceholders(rawText, memory, worldCtx) {
  if (!rawText) return '';
  return String(rawText).replace(/\[([^\]]+)\]/g, (full, inner) => {
    const expr = inner.trim();
    const low = expr.toLowerCase();

    if (low === 'name' || low === 'someone') return worldCtx.playerName || 'PLAYER';
    if (low === 'area') return worldCtx.areaName || 'WORLD';
    if (low === 'main area') return worldCtx.mainAreaName || worldCtx.areaName || 'WORLD';
    if (low === 'heard') return memory.lastHeard || '';
    if (low === 'received') return memory.lastReceived || '';
    if (low === 'people') return '1';
    if (low === 'time') {
      const d = new Date();
      return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    }
    if (low === 'timer') {
      if (memory.timerStart === null) return '0s';
      const sec = Math.max(0, (worldCtx.now || 0) - memory.timerStart);
      return `${sec.toFixed(1)}s`;
    }

    // [number min max (repeat)]
    let m = expr.match(/^number\s+(-?\d+)\s+(-?\d+)(?:\s+(\d+))?$/i);
    if (m) {
      const a = parseInt(m[1], 10);
      const b = parseInt(m[2], 10);
      const lo = Math.min(a, b);
      const hi = Math.max(a, b);
      const rep = clamp(parseInt(m[3], 10) || 1, 1, 12);
      const out = [];
      for (let i = 0; i < rep; i++) {
        out.push(String(lo + Math.floor(Math.random() * (hi - lo + 1))));
      }
      return out.join(' ');
    }

    // [letter a z (repeat)]
    m = expr.match(/^letter\s+([a-z])\s+([a-z])(?:\s+(\d+))?$/i);
    if (m) {
      const c1 = m[1].toUpperCase().charCodeAt(0);
      const c2 = m[2].toUpperCase().charCodeAt(0);
      const lo = Math.min(c1, c2);
      const hi = Math.max(c1, c2);
      const rep = clamp(parseInt(m[3], 10) || 1, 1, 16);
      let s = '';
      for (let i = 0; i < rep; i++) {
        s += String.fromCharCode(lo + Math.floor(Math.random() * (hi - lo + 1)));
      }
      return s;
    }

    // [random a, b, c]
    m = expr.match(/^random\s+([\s\S]+)$/i);
    if (m) {
      const choices = m[1].split(',').map(x => x.trim()).filter(Boolean);
      if (choices.length > 0) return choices[Math.floor(Math.random() * choices.length)];
      return '';
    }

    // [value their coins] or [value coins]
    m = expr.match(/^value\s+(?:(their)\s+)?([\s\S]+)$/i);
    if (m) {
      const sc = m[1] ? 'player' : 'self';
      return String(getNumericVar(memory, worldCtx, sc, m[2].trim()));
    }

    // [list has N] / [list is N]
    m = expr.match(/^list\s+(has|is)\s+(\d+)$/i);
    if (m) {
      const src = m[1].toLowerCase() === 'has' ? Array.from(memory.has) : Array.from(memory.states);
      const lim = clamp(parseInt(m[2], 10) || 5, 1, 20);
      if (src.length === 0) return 'nothing';
      const shuffled = src.slice().sort(() => Math.random() - 0.5).slice(0, lim);
      return shuffled.join(', ');
    }

    return full;
  });
}

function normalizeNoteToken(tok) {
  const t = String(tok || '').trim().toUpperCase().replace(/♭/g, 'B').replace(/♯/g, '#');
  const m = t.match(/^([A-G])([#B]?)(\d?)$/);
  if (!m) return t;
  const flatMap = { DB: 'C#', EB: 'D#', GB: 'F#', AB: 'G#', BB: 'A#', CB: 'B', FB: 'E' };
  let pitch = m[1] + m[2];
  if (flatMap[pitch]) pitch = flatMap[pitch];
  return pitch + m[3];
}

function matchesNoteSequence(recentNotes, targetStr) {
  if (!Array.isArray(recentNotes) || recentNotes.length === 0) return false;
  const tokens = String(targetStr || '')
    .trim()
    .split(/[\s,]+/)
    .map(normalizeNoteToken)
    .filter(Boolean);
  if (tokens.length === 0) return true;
  if (recentNotes.length < tokens.length) return false;
  const checkOctave = tokens.some(t => /\d$/.test(t));
  const slice = recentNotes.slice(-tokens.length);
  for (let i = 0; i < tokens.length; i++) {
    const want = tokens[i];
    const got = normalizeNoteToken(checkOctave ? slice[i].fullNote : slice[i].note);
    const cmpGot = /\d$/.test(want) ? got : got.replace(/\d+$/, '');
    if (cmpGot !== want) return false;
  }
  return true;
}

/* =========================================================================
   EVALUATE PREDICATES & SELECT MATCHING RULE (4-TIER PRIORITY)
   ========================================================================= */
function evalAtom(atom, memory, event, worldCtx) {
  switch (atom.kind) {
    case 'hears-notes': {
      if (event.type !== 'hears-notes') return false;
      if (atom.any) return true;
      return matchesNoteSequence(event.recentNotes || [], atom.value);
    }
    case 'hears': {
      if (event.type !== 'hears') return false;
      if (atom.peer) {
        if (!event.peerName || !matchesTextNeedle(event.peerName, atom.peer, false)) return false;
      } else if (event.peerName) {
        // Non-@ hears only listens to players unless explicitly targeting @peer
        return false;
      }
      if (atom.any) return true;
      return matchesTextNeedle(event.text || '', atom.value, atom.exact, atom.exactWord);
    }
    case 'gets': {
      if (event.type !== 'gets') return false;
      if (atom.any) return true;
      return matchesTextNeedle(event.itemName || '', atom.value, atom.exact);
    }
    case 'touches': {
      if (event.type !== 'touches' && event.type !== 'act') return false;
      if (atom.any) return true;
      return Boolean(event.itemName && matchesTextNeedle(event.itemName, atom.value, atom.exact));
    }
    case 'hits': {
      if (event.type !== 'hits') return false;
      if (atom.any) return true;
      return Boolean(event.itemName && matchesTextNeedle(event.itemName, atom.value, atom.exact));
    }
    case 'sees': {
      if (event.type !== 'sees') return false;
      if (atom.any) return true;
      return matchesTextNeedle(event.verb || '', atom.value, atom.exact);
    }
    case 'sees-peer': {
      if (event.type !== 'peer-action') return false;
      if (!event.peerName || !matchesTextNeedle(event.peerName, atom.peer, false)) return false;
      if (!atom.action || atom.action === '*') return true;
      return matchesTextNeedle(event.action || '', atom.action, false);
    }
    case 'approaches': return event.type === 'approaches';
    case 'nears': return event.type === 'nears';
    case 'reaches': return event.type === 'reaches';
    case 'entered': return event.type === 'entered';
    case 'viewed': return event.type === 'viewed';
    case 'activated': return event.type === 'activated';
    case 'ends': {
      if (event.type !== 'ends') return false;
      if (atom.any) return true;
      return matchesTextNeedle(event.name || '', atom.value, atom.exact);
    }
    case 'someone': {
      if (event.type !== 'someone' || event.sub !== atom.sub) return false;
      if (atom.any) return true;
      if (atom.sub === 'plays-notes') {
        return matchesNoteSequence(event.recentNotes || [], atom.value);
      }
      return matchesTextNeedle(event.value || '', atom.value, atom.exact);
    }
    case 'is': {
      const hasSt = memory.states.has(atom.state);
      return atom.neg ? !hasSt : hasSt;
    }
    case 'has': {
      let found = false;
      if (atom.any) {
        found = memory.has.size > 0;
      } else {
        for (const it of memory.has) {
          if (matchesTextNeedle(it, atom.value, atom.exact)) {
            found = true;
            break;
          }
        }
      }
      return atom.neg ? !found : found;
    }
    case 'they-are': {
      const hasSt = Boolean(worldCtx.playerStates && worldCtx.playerStates.has(atom.state));
      return atom.neg ? !hasSt : hasSt;
    }
    case 'they-gear': {
      let equipped = '';
      if (atom.slot === 'hold') equipped = worldCtx.holdName || '';
      else if (atom.slot === 'wear') {
        const list = Array.isArray(worldCtx.wearNames)
          ? worldCtx.wearNames
          : (worldCtx.wearName ? [worldCtx.wearName] : []);
        let ok = false;
        if (atom.any) ok = list.length > 0;
        else {
          for (let wi = 0; wi < list.length; wi++) {
            if (matchesTextNeedle(list[wi], atom.value, atom.exact)) {
              ok = true;
              break;
            }
          }
        }
        return atom.neg ? !ok : ok;
      }
      else if (atom.slot === 'mount') equipped = worldCtx.mountName || '';
      else if (atom.slot === 'embody') equipped = worldCtx.bodyName || '';
      else if (atom.slot === 'attached') equipped = worldCtx.attachedName || '';
      else if (atom.slot === 'possess') {
        const poss = worldCtx.possessions || new Set();
        let ok = false;
        if (atom.any) ok = poss.size > 0;
        else {
          for (const p of poss) {
            if (matchesTextNeedle(p, atom.value, atom.exact)) {
              ok = true;
              break;
            }
          }
        }
        return atom.neg ? !ok : ok;
      }
      const hasMatch = atom.any ? Boolean(equipped) : Boolean(equipped && matchesTextNeedle(equipped, atom.value, atom.exact));
      return atom.neg ? !hasMatch : hasMatch;
    }
    case 'they-move': {
      if (atom.dir === 'right') return (worldCtx.playerVx || 0) > 8;
      if (atom.dir === 'left') return (worldCtx.playerVx || 0) < -8;
      if (atom.dir === 'up') return (worldCtx.playerVy || 0) < -8;
      if (atom.dir === 'down') return (worldCtx.playerVy || 0) > 8;
      return false;
    }
    case 'currently': {
      if ((atom.value || '').trim().toLowerCase() === 'playing') {
        const playing = Boolean(worldCtx.musicPlaying);
        return atom.neg ? !playing : playing;
      }
      const curName = (memory.activeDynamic && memory.activeDynamic.name) || '';
      const ok = atom.any ? Boolean(curName) : Boolean(curName && matchesTextNeedle(curName, atom.value, atom.exact));
      return atom.neg ? !ok : ok;
    }
    case 'in-area': {
      const curName = worldCtx.areaName || '';
      const mainName = worldCtx.mainAreaName || '';
      const ok = matchesTextNeedle(curName, atom.value, atom.exact)
        || (Boolean(mainName) && matchesTextNeedle(mainName, atom.value, atom.exact));
      return atom.neg ? !ok : ok;
    }
    case 'chance': {
      const ok = (Math.random() * 100) < atom.pct;
      return atom.neg ? !ok : ok;
    }
    case 'builtin-flag': {
      let v = false;
      if (atom.flag === 'sitting') v = Boolean(worldCtx.sitting);
      else if (atom.flag === 'lying') v = Boolean(worldCtx.lying);
      else if (atom.flag === 'editor' || atom.flag === 'account') v = true;
      return atom.neg ? !v : v;
    }
    case 'compare': {
      const lhsVal = getNumericVar(memory, worldCtx, atom.scope, atom.varName);
      const rhsStr = resolveTextPlaceholders(atom.rhs, memory, worldCtx);
      const rhsVal = Number(rhsStr);
      if (!Number.isFinite(rhsVal)) return false;
      if (atom.op === '<') return lhsVal < rhsVal;
      if (atom.op === '<=') return lhsVal <= rhsVal;
      if (atom.op === '>') return lhsVal > rhsVal;
      if (atom.op === '>=') return lhsVal >= rhsVal;
      if (atom.op === '==') return lhsVal === rhsVal;
      if (atom.op === '!=') return lhsVal !== rhsVal;
      return false;
    }
    default:
      return false;
  }
}

function evalCondition(cond, memory, event, worldCtx) {
  if (!cond || cond.branches.length === 0) return true;
  for (let b = 0; b < cond.branches.length; b++) {
    const andGroups = cond.branches[b];
    let branchOk = true;
    for (let g = 0; g < andGroups.length; g++) {
      const orAtoms = andGroups[g];
      let groupOk = false;
      for (let a = 0; a < orAtoms.length; a++) {
        if (evalAtom(orAtoms[a], memory, event, worldCtx)) {
          groupOk = true;
          break;
        }
      }
      if (!groupOk) {
        branchOk = false;
        break;
      }
    }
    if (branchOk) return true;
  }
  return false;
}

function pickRandomRule(candidates, lastRuleId) {
  if (candidates.length === 0) return null;
  if (candidates.length === 1) return candidates[0];
  const nonRepeat = candidates.filter(r => r.id !== lastRuleId);
  const pool = nonRepeat.length > 0 ? nonRepeat : candidates;
  return pool[Math.floor(Math.random() * pool.length)];
}

export function evaluateInteractingEvent(program, memory, event, worldCtx) {
  if (!program || !memory || program.ruleCount === 0) return null;

  const localId = memory.contextId || '__global__';
  const localRules = (localId !== '__global__' && program.contexts[localId]) ? program.contexts[localId] : [];
  const globalRules = program.contexts.__global__ || [];

  // Events that can trigger non-event (state/default) conversation lines:
  // - Sub-contexts (`- `) catch unmatched chat (`hears`) so dialogue prompts can gently re-prompt.
  // - Global `ON SPACE` lines only fire on `act` / `touches` (never interrupting unrelated player chat unless `Hears *:` is scripted).
  const allowLocalDefaultLines = event.type === 'act' || event.type === 'hears' || event.type === 'touches';
  const allowGlobalDefaultLines = event.type === 'act' || event.type === 'touches';

  // Priority 1: Local context event-matching rules
  let chosen = null;
  if (localRules.length > 0) {
    const matches = localRules.filter(r => r.hasEvent && evalCondition(r.cond, memory, event, worldCtx));
    chosen = pickRandomRule(matches, memory.lastRuleId);
  }

  // Priority 2: Global context event-matching rules
  if (!chosen) {
    const matches = globalRules.filter(r => r.hasEvent && evalCondition(r.cond, memory, event, worldCtx));
    chosen = pickRandomRule(matches, memory.lastRuleId);
  }

  // Priority 3: Local context state/default rules (when acting/speaking in an active sub-context)
  if (!chosen && allowLocalDefaultLines && localRules.length > 0) {
    // Prefer conditional state lines over bare unconditional fallback lines if any match
    const condMatches = localRules.filter(r => !r.hasEvent && r.cond.branches.length > 0 && evalCondition(r.cond, memory, event, worldCtx));
    const bareMatches = localRules.filter(r => !r.hasEvent && r.cond.branches.length === 0);
    chosen = pickRandomRule(condMatches.length > 0 ? condMatches : bareMatches, memory.lastRuleId);
  }

  // Priority 4: Global context state/default rules (Space / touch interactions)
  if (!chosen && allowGlobalDefaultLines && (localId === '__global__' || localRules.length === 0)) {
    const condMatches = globalRules.filter(r => !r.hasEvent && r.cond.branches.length > 0 && evalCondition(r.cond, memory, event, worldCtx));
    const bareMatches = globalRules.filter(r => !r.hasEvent && r.cond.branches.length === 0);
    chosen = pickRandomRule(condMatches.length > 0 ? condMatches : bareMatches, memory.lastRuleId);
  }

  if (!chosen) return null;

  memory.lastRuleId = chosen.id;

  // Compute context transitions & immediate follow-ups (`>` and `> marker`)
  const outSegments = chosen.segments.slice();
  let nextContext = memory.contextId || '__global__';

  if (chosen.jump) {
    if (chosen.jump.type === 'marker') {
      const mk = program.markers[chosen.jump.target];
      if (mk) {
        nextContext = mk.contextId;
        if (mk.introRule) {
          outSegments.push(...mk.introRule.segments);
        }
      }
    } else if (chosen.jump.type === 'toggle') {
      if (chosen.childContextId && program.contexts[chosen.childContextId] && program.contexts[chosen.childContextId].length > 0) {
        // Parent line ending with `>` -> immediately enter child context & pick a line!
        nextContext = chosen.childContextId;
        const childCandidates = program.contexts[chosen.childContextId].filter(
          r => !r.hasEvent && evalCondition(r.cond, memory, event, worldCtx)
        );
        const childPick = pickRandomRule(childCandidates, -1);
        if (childPick) {
          outSegments.push(...childPick.segments);
          if (childPick.jump && childPick.jump.type === 'toggle') {
            nextContext = '__global__';
          }
        }
      } else {
        // Inside a context, trailing `>` returns to global!
        nextContext = '__global__';
      }
    }
  } else if (chosen.childContextId && program.contexts[chosen.childContextId] && program.contexts[chosen.childContextId].length > 0) {
    // Entering a parent rule that has `- ` sub-lines automatically focuses that context
    nextContext = chosen.childContextId;
  }

  memory.contextId = nextContext;

  return {
    rule: chosen,
    segments: outSegments,
    nextContext
  };
}

/* =========================================================================
   VISUAL BUILDER HELPERS (EXTRACT / FORMAT / DELETE LINES)
   ========================================================================= */
export function extractVisualRuleSummaries(rawScript) {
  const lines = String(rawScript || '').replace(/\r\n/g, '\n').split('\n');
  const items = [];
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    if (!t || t.startsWith('//') || t.startsWith('/*') || t.startsWith('*')) continue;
    const isSub = t.startsWith('-');
    const isMarker = t.startsWith('#');
    const body = isSub ? t.slice(1).trim() : t;
    const protectedL = protectEscapes(body);
    const cIdx = findConditionColon(protectedL);
    let badge = isMarker ? 'MARKER' : (isSub ? 'SUB' : 'DEFAULT');
    let preview = body;

    if (isMarker) {
      const mm = body.match(/^#(\S+)(?:\s+([\s\S]*))?$/);
      if (mm) {
        badge = `#${mm[1].toUpperCase()}`;
        preview = (mm[2] || '(context block)').trim();
      }
    } else if (cIdx > 0) {
      const lhs = restoreEscapes(protectedL.slice(0, cIdx)).trim();
      if (looksLikeConditionHead(lhs)) {
        badge = (isSub ? '- ' : '') + lhs.toUpperCase();
        preview = restoreEscapes(protectedL.slice(cIdx + 1)).trim() || '(action)';
      }
    } else {
      const noColonM = protectedL.match(
        /^((?:when\s+)?(?:someone\s+(?:arrives?|arrived|enters?|entered)|arrives?|approaches|nears|reaches|touches|touched))\s*(?:,\s*(?:then\s+)?|\bthen\s+|(?=\/|https?:\/\/|spotify:|(?:www\.|m\.|music\.)?youtube\.com\/|youtu\.be\/|open\.spotify\.com\/))([\s\S]+)$/i
      );
      if (noColonM) {
        badge = (isSub ? '- ' : '') + restoreEscapes(noColonM[1]).trim().toUpperCase();
        preview = restoreEscapes(noColonM[2]).trim() || '(action)';
      }
    }

    items.push({
      lineIdx: i,
      badge: badge.slice(0, 26),
      text: preview,
      isSub,
      isMarker
    });
  }
  return items;
}

export function deleteInteractScriptLine(rawScript, lineIdx) {
  const lines = String(rawScript || '').replace(/\r\n/g, '\n').split('\n');
  if (lineIdx < 0 || lineIdx >= lines.length) return rawScript;
  lines.splice(lineIdx, 1);
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

export function formatVisualInteractRule({ triggerKind, triggerVal, speech, actionKind, actionVal }) {
  const tv = String(triggerVal || '').trim();
  const sp = String(speech || '').trim();
  const av = String(actionVal || '').trim();

  let lhs = '';
  switch (triggerKind) {
    case 'default': lhs = ''; break;
    case 'someone_arrives': lhs = 'When someone arrives'; break;
    case 'hears': lhs = tv ? `Hears ${tv}` : 'Hears'; break;
    case 'hears_notes': lhs = `Hears-notes ${tv || 'C E G C'}`; break;
    case 'gets': lhs = tv ? `Gets ${tv}` : 'Gets'; break;
    case 'touches': lhs = tv ? `Touches ${tv}` : 'Touches'; break;
    case 'approaches': lhs = 'Approaches'; break;
    case 'nears': lhs = 'Nears'; break;
    case 'reaches': lhs = 'Reaches'; break;
    case 'someone_says': lhs = tv ? `Someone says ${tv}` : 'Someone says'; break;
    case 'is': lhs = `Is ${tv || 'active'}`; break;
    case 'isnt': lhs = `Isn't ${tv || 'active'}`; break;
    case 'they_are': lhs = `They are ${tv || 'friendly'}`; break;
    case 'they_arent': lhs = `They aren't ${tv || 'friendly'}`; break;
    default: lhs = ''; break;
  }

  let act = '';
  switch (actionKind) {
    case 'none': act = ''; break;
    case 'gives': act = av ? `/gives ${av}` : ''; break;
    case 'plays': act = `/plays ${(av || 'chime').toLowerCase()}`; break;
    case 'play_media': act = `/plays ${av || 'https://youtu.be/B7QONhkLVtk'}`; break;
    case 'radio_media': act = `/radio ${av || 'https://youtu.be/B7QONhkLVtk'}`; break;
    case 'stops': act = '/stops'; break;
    case 'is': act = `/is ${av || 'active'}`; break;
    case 'isnt': act = `/isn't ${av || 'active'}`; break;
    case 'they_are': act = `/they are ${av || 'friendly'}`; break;
    case 'they_arent': act = `/they aren't ${av || 'friendly'}`; break;
    case 'activates': act = '/activates'; break;
    case 'bumps': act = `/bumps ${av || '300 70'}`; break;
    case 'heals': act = `/heals ${av || '50'}`; break;
    case 'harms': act = `/harms ${av || '20'}`; break;
    case 'rumbles': act = `/rumbles ${av || '2'}`; break;
    case 'frame': act = `/frame ${av || '2'}`; break;
    case 'dynamic': act = av ? `/${av}` : ''; break;
    default: act = ''; break;
  }

  const rhs = [sp, act].filter(Boolean).join(' ').trim();
  if (!rhs) return '';
  return lhs ? `${lhs}: ${rhs}` : rhs;
}

/* =========================================================================
   2-FRAME ANIMATION, PLAYER FACING & AMBIENT PARTICLE HELPERS
   Shared across world rendering, Create Editor preview, Studio & sidebar.
   ========================================================================= */
export function evalInteractingAutoFrame(opts, tSec, seed = 0) {
  const t = Math.max(0, Number(tSec) || 0);
  const s = Number(seed) || 0;
  const steady = Boolean(opts && opts.steadyChange);
  const slow = Boolean(opts && opts.slowChange);

  if (steady) {
    const step = slow ? 1.15 : 0.42;
    return Math.floor((t + Math.abs(s) * 0.37) / step) % 2;
  }

  // Organic stepped timing (lively natural alternation without 1-frame flicker)
  const step = slow ? 0.95 : 0.36;
  const bucket = Math.floor(t / step + s * 3.17);
  const raw = Math.sin(bucket * 127.1 + s * 311.7) * 43758.5453;
  const h = raw - Math.floor(raw);
  return h > 0.55 ? 1 : 0;
}

export function interactingShouldAutoAnimate(sp, prog = null, hasManualFrame = false) {
  if (!sp || sp.type !== 'INTERACTING') return false;
  if (sp.subType === 'TOGGLE' || sp.subType === 'CYCLE') return false;
  if (hasManualFrame) return false;
  const opts = sp.interactOpts || {};
  if (prog && prog.usesManualFrames && !opts.steadyChange && !opts.slowChange) return false;
  return true;
}

export function applyFlipToOrient(orient, desiredFlip) {
  const o = ((Math.round(Number(orient) || 0) % 8) + 8) % 8;
  const curFlip = o >= 4;
  if (Boolean(desiredFlip) === curFlip) return o;
  return curFlip ? ((8 - o) & 3) : ((4 + ((4 - o) & 3)) & 7);
}

export function resolveInteractingFacingOrient(tx, ty, sp, baseOrient, playerCx, playerCy, isPlayMode, tileSize = 19) {
  const opts = (sp && sp.interactOpts) || {};
  if (!isPlayMode || opts.nonFlipping) return baseOrient;
  const objCx = (tx + 0.5) * tileSize;
  const objCy = (ty + 0.5) * tileSize;
  const dx = playerCx - objCx;
  const dy = Math.abs(playerCy - objCy);
  if (Math.abs(dx) > 13 * tileSize || dy > 9 * tileSize) return baseOrient;
  if (Math.abs(dx) <= 5) return baseOrient;
  const faceLeft = opts.facesAway ? (dx >= 0) : (dx < 0);
  return applyFlipToOrient(baseOrient, faceLeft);
}

export function hasInteractingAmbientFx(opts) {
  if (!opts) return false;
  return Boolean(
    opts.fxHot ||
    opts.fxSteamy ||
    opts.fxBubbly ||
    opts.fxShiny ||
    opts.fxBristling ||
    opts.fxDripping
  );
}

/* Crisp deterministic preview overlay for Interacting ambient particle attributes */
export function drawInteractingAmbientPreviewFX(ctx, opts, cx, footY, drawDim, tSec) {
  if (!ctx || !opts || !hasInteractingAmbientFx(opts)) return;
  const t = Number(tSec) || 0;
  const topY = footY - drawDim;
  const halfW = drawDim * 0.45;
  const pxUnit = Math.max(2, Math.round(drawDim / 18));

  ctx.save();
  if (opts.fxHot) {
    for (let i = 0; i < 5; i++) {
      const p = (t * 0.95 + i * 0.21) % 1;
      const sx = Math.round(cx + Math.sin(i * 2.4 + p * 5) * halfW * 0.72);
      const sy = Math.round(footY - drawDim * 0.2 - p * (drawDim * 0.92));
      ctx.globalAlpha = Math.sin(p * Math.PI) * 0.95;
      ctx.fillStyle = i % 2 === 0 ? '#ff6a2b' : '#ffd25a';
      ctx.fillRect(sx, sy, pxUnit, pxUnit);
    }
  }
  if (opts.fxSteamy) {
    for (let i = 0; i < 4; i++) {
      const p = (t * 0.58 + i * 0.27) % 1;
      const sx = Math.round(cx + Math.sin(p * 4.5 + i * 1.9) * halfW * 0.6);
      const sy = Math.round(topY + drawDim * 0.25 - p * (drawDim * 0.65));
      const sz = pxUnit + Math.round(p * pxUnit);
      ctx.globalAlpha = Math.sin(p * Math.PI) * 0.42;
      ctx.fillStyle = '#e8eff7';
      ctx.fillRect(sx - Math.floor(sz * 0.5), sy - Math.floor(sz * 0.5), sz, sz);
    }
  }
  if (opts.fxBubbly) {
    for (let i = 0; i < 4; i++) {
      const p = (t * 0.68 + i * 0.26) % 1;
      const sx = Math.round(cx + Math.sin(p * 6 + i * 2.2) * halfW * 0.68);
      const sy = Math.round(footY - drawDim * 0.15 - p * (drawDim * 0.95));
      const sz = pxUnit + 1;
      ctx.globalAlpha = Math.sin(p * Math.PI) * 0.58;
      ctx.fillStyle = '#7ec3e8';
      ctx.fillRect(sx, sy, sz, sz);
      ctx.globalAlpha = Math.sin(p * Math.PI) * 0.95;
      ctx.fillStyle = '#eef9ff';
      ctx.fillRect(sx, sy, Math.max(1, Math.floor(sz * 0.5)), Math.max(1, Math.floor(sz * 0.5)));
    }
  }
  if (opts.fxShiny) {
    for (let i = 0; i < 4; i++) {
      const p = (t * 1.15 + i * 0.29) % 1;
      const tw = Math.sin(p * Math.PI);
      if (tw <= 0.08) continue;
      const cycle = Math.floor(t * 1.15 + i * 0.29);
      const rx = ((Math.sin((cycle + i * 7) * 19.3) * 0.5 + 0.5) - 0.5) * drawDim * 0.9;
      const ry = ((Math.sin((cycle + i * 11) * 31.7) * 0.5 + 0.5)) * drawDim * 0.85;
      const sx = Math.round(cx + rx);
      const sy = Math.round(topY + ry);
      ctx.globalAlpha = tw * 0.95;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(sx, sy, pxUnit, pxUnit);
      if (tw > 0.45) {
        ctx.globalAlpha = tw * 0.72;
        ctx.fillStyle = '#ffe8a3';
        ctx.fillRect(sx - pxUnit, sy, pxUnit * 3, pxUnit);
        ctx.fillRect(sx, sy - pxUnit, pxUnit, pxUnit * 3);
      }
    }
  }
  if (opts.fxBristling) {
    for (let i = 0; i < 6; i++) {
      const p = (t * 1.65 + i * 0.17) % 1;
      const ang = (Math.PI * 2 * i) / 6 + Math.floor(t * 1.65 + i * 0.17) * 0.7;
      const rad = drawDim * (0.34 + p * 0.34);
      const sx = Math.round(cx + Math.cos(ang) * rad);
      const sy = Math.round(topY + drawDim * 0.5 + Math.sin(ang) * rad * 0.85);
      ctx.globalAlpha = (1 - p) * 0.92;
      ctx.fillStyle = i % 2 === 0 ? '#ffd48c' : '#a8e6ff';
      ctx.fillRect(sx, sy, pxUnit, pxUnit);
    }
  }
  if (opts.fxDripping) {
    for (let i = 0; i < 3; i++) {
      const p = (t * 0.95 + i * 0.34) % 1;
      const sx = Math.round(cx + (i - 1) * halfW * 0.65);
      const sy = Math.round(topY + drawDim * 0.45 + p * p * (drawDim * 0.65));
      ctx.globalAlpha = clamp((1 - p) * 1.25, 0, 0.95);
      ctx.fillStyle = '#6ec6ff';
      ctx.fillRect(sx, sy, pxUnit, pxUnit + 1);
    }
  }
  ctx.restore();
}
