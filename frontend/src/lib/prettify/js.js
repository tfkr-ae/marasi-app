// Lays out JavaScript by its tokens, following just enough of the grammar to
// know what a brace, a slash or a line break means where it stands. It never
// builds a syntax tree, so code that is cut short or invalid is laid out as
// far as it can be read.
//
// A line break can end a statement in JavaScript, so two rules hold for every
// gap between tokens. A gap with a line break in the source keeps one. A new
// one is only added where it can't end a statement early or late: after `{`,
// `;`, `,`, the colon of a `case` and the head of a body without braces, ahead
// of `}`, and after the `}` of a block. Template literals are copied whole, code
// inside `${}` included.
//
// On a line, spaces are added around what joins two operands and after what
// introduces one, and none are taken away. Where the scanner can't tell the
// two kinds of operator apart, the spacing stays as it was written.
import { lineBreak } from "./lines.js";

// What a frame of the stack holds. BLOCK (the text itself, too) and SWITCH
// hold statements.
const BLOCK = 0, SWITCH = 1, OBJECT = 2, CLASS = 3, PAREN = 4, BRACKET = 5, TEMPLATE = 6;

// What a closed frame leaves behind it.
const VALUE = 0; // an operand
const STATEMENT = 1; // the end of a statement
const MEMBER = 2; // the end of a class member
const HEAD = 3; // the head of a statement whose body comes next: `if (…)`
const PARAMS = 4; // a function's parameters: its body comes next
const SWITCH_HEAD = 5;

// `await` outside any function: an operator only if the text is a module.
const TOP_LEVEL = 2;

// The token before the one at hand, where that matters. These are also the
// words with a meaning of their own.
const NONE = 0, OTHER = 1, NAME = 2, DOT = 3, COMMA = 4, ARROW = 5, STAR = 6, AT = 7, BLOCK_END = 8, CASE_END = 9;
const ASYNC = 10, AWAIT = 11, YIELD = 12, OF = 13, STATIC = 14, ACCESSOR = 15, LET = 16;
const VAR = 17, FUNCTION = 18, CLASS_WORD = 19, CONTROL = 20, FOR = 21, WHILE = 22, SWITCH_WORD = 23, CATCH = 24;
const ELSE = 25, FINALLY = 26, DO = 27, TRY = 28, RETURN = 29, BREAK = 30, DEBUGGER = 31, CASE = 32, DEFAULT = 33;
const EXPORT = 34, IMPORT = 35, OPERATOR = 36, IN = 37, DO_WHILE = 38, SWITCH_HEAD_END = 39, IMPORT_WORD = 40, IF = 41;

const WORDS = new Map(Object.entries({
  async: ASYNC, await: AWAIT, yield: YIELD, of: OF, static: STATIC, get: ACCESSOR, set: ACCESSOR, accessor: ACCESSOR,
  let: LET, var: VAR, const: VAR, function: FUNCTION, class: CLASS_WORD, if: IF, with: CONTROL, for: FOR,
  while: WHILE, switch: SWITCH_WORD, catch: CATCH, else: ELSE, finally: FINALLY, do: DO, try: TRY, return: RETURN,
  break: BREAK, continue: BREAK, debugger: DEBUGGER, case: CASE, default: DEFAULT, export: EXPORT, import: IMPORT,
  throw: OPERATOR, typeof: OPERATOR, void: OPERATOR, delete: OPERATOR, new: OPERATOR, extends: OPERATOR,
  in: IN, instanceof: IN,
}));
const LONGEST_WORD = 10;

// Whether a token at the start of a line starts a statement there.
const NEVER = 0; // it only ever continues one
const ALWAYS = 1; // after an operand it can't continue one: a name, a string
const EITHER = 2; // it continues one that can go on: `(`, `[`, `/`, `+`

const isSpace = (c) => c === 32 || (c >= 9 && c <= 13);
const isLineEnd = (c) => c === 10 || c === 13 || c === 0x2028 || c === 0x2029;
const isDigit = (c) => c >= 48 && c <= 57;
const LINE_END = /[\n\r\u2028\u2029]/;
// Whitespace to JavaScript but text to the app, so it stays where it is.
const isWideSpace = (c) =>
  c >= 0xa0 &&
  (c === 0xa0 || c === 0xfeff || c === 0x1680 || (c >= 0x2000 && c <= 0x200a) || c === 0x2028 || c === 0x2029 || c === 0x202f || c === 0x205f || c === 0x3000);
const isNamePart = (c) =>
  (c >= 97 && c <= 122) || (c >= 65 && c <= 90) || isDigit(c) || c === 95 || c === 36 || (c >= 128 && !isWideSpace(c));

const ESCAPE = /\\u(?:[0-9a-fA-F]{4}|\{[0-9a-fA-F]*\}?)/y;
const NUMBER = /0[xXbBoO]\w*|(?:\d[\d_]*)?\.?[\d_]*(?:[eE][+-]?[\d_]+)?n?/y;

/** Where the name at `i` ends, unicode escapes included; `i` when there is none. */
function nameEnd(text, i) {
  for (;;) {
    while (isNamePart(text.charCodeAt(i))) i++;
    if (text.charCodeAt(i) !== 92) return i;
    ESCAPE.lastIndex = i;
    if (!ESCAPE.test(text)) return i;
    i = ESCAPE.lastIndex;
  }
}

function lineEnd(text, i) {
  while (i < text.length && !isLineEnd(text.charCodeAt(i))) i++;
  return i;
}

/** Where the operator at `i` that joins two operands ends: a space inside `>>>=` would split it. */
function joinerEnd(text, i) {
  const c = text.charCodeAt(i++);
  let next = text.charCodeAt(i);
  if (next === c ? c === 38 || c === 42 || (c >= 60 && c <= 63) || c === 124 : c === 33) next = text.charCodeAt(++i); // && ** << == >> ?? || !=
  if (c === 62 && next === 62 && text.charCodeAt(i - 1) === 62) next = text.charCodeAt(++i); // >>>
  return next === 61 ? i + 1 : i;
}

/** Where the string at `i` ends; at its line's end when it isn't closed. */
function stringEnd(text, i) {
  const quote = text.charCodeAt(i++);
  for (; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c === quote) return i + 1;
    if (c === 10 || c === 13) return i;
    if (c === 92 && text.charCodeAt(++i) === 13 && text.charCodeAt(i + 1) === 10) i++;
  }
  return text.length;
}

/** Where the regular expression at `i` ends, flags included, or -1 when its line ends first. */
function regexEnd(text, i) {
  let inClass = false;
  for (i++; i < text.length; i++) {
    let c = text.charCodeAt(i);
    if (c === 92) c = text.charCodeAt(++i);
    else if (c === 91) inClass = true;
    else if (c === 93) inClass = false;
    else if (c === 47 && !inClass) return nameEnd(text, i + 1);
    if (isLineEnd(c)) return -1;
  }
  return text.length;
}

const frame = (type, after, indent, outer) => ({
  type,
  after,
  // The indentation of its lines, and of the line that closes it.
  indent: indent + 1,
  close: indent,
  // Nothing in it yet, and nothing but comments.
  empty: true,
  bare: true,
  // Past the start of a statement, member or property.
  going: false,
  // How many statement heads without a brace (`if (…)`, `else`) the statement
  // at hand is the body of, and that number for each `if` an `else` may follow.
  nest: 0,
  ifs: null,
  // At a property's or member's name, where every word is only a name.
  key: type === OBJECT || type === CLASS,
  // `?` still without its `:`.
  ternaries: 0,
  // Whether `yield` and `await` are operators. An async arrow function
  // without braces changes `await` up to its end, `ownAwait` is what it was.
  yield: outer?.yield ?? false,
  await: outer?.await ?? TOP_LEVEL,
  ownAwait: outer?.await ?? TOP_LEVEL,
  // For each `class` whose body hasn't come yet, whether it is a declaration.
  classes: null,
  // The parts of a statement or member read so far.
  binding: false,
  module: false,
  decorated: false,
  inCase: false,
  generator: false,
  async: false,
  // SWITCH: past its first case. PAREN: the head of a `for`, the arguments of
  // `async`, the function whose parameters these are. BLOCK: the body of a
  // `do`, or of an arrow function, which no operator can follow.
  cased: false,
  isFor: false,
  isAsync: false,
  fn: null,
  isDo: false,
  complete: false,
});

export function js(text) {
  const end = text.length;
  const out = [];
  let copied = 0; // the text up to here is in `out`

  const stack = [];
  let braces = 0; // frames on the stack that `}` closes
  let templates = 0; // those that are inside a template, where nothing changes
  let f = frame(BLOCK, STATEMENT, -1);

  // What the last token leaves: whether an operand comes next, so that a
  // slash starts a regular expression, whether a statement or a declaration
  // can start, and whether no operator can follow (`var a`, `break b`).
  let operand = true;
  let start = true;
  let declaration = false;
  let complete = false;
  let prev = NONE;
  let fn = null; // the `function` whose parameters come next
  let head = null; // the function whose body comes next
  let asyncArrow = false; // `async a` or `async (…)`, if `=>` comes next
  let afterDo = false; // the block of a `do`, if `while` comes next

  let line = 0; // the indentation of the line being written
  let wantBreak = false; // ahead of the next token
  let wantSpace = false; // ahead of it, if it stays on the line
  let bodyNext = false; // whether the body of `if (…)`, `for (…)` or `else` comes next
  let blockNest = 0; // the `nest` of the statement the last block ended, or -1 for a `do`
  let numberEnd = -1; // where the last number ends
  let i = 0;
  let gap = 0; // where the whitespace ahead of `i` starts
  let breaks = 0; // the line breaks in it
  let rest = false; // whether the text left is copied as it is
  let newline = true; // whether a line ended since the last token, comments included

  const holdsStatements = () => f.type === BLOCK || f.type === SWITCH;

  const indent = () => {
    if (f.type >= PAREN) return f.indent;
    return f.indent + f.nest + (f.cased ? 1 : 0) + (f.going ? 1 : 0);
  };

  /** Writes the whitespace ahead of the token at `i`. */
  function place(depth, added, closing = false) {
    if (templates || i === 0) return;
    let space;
    if (gap === 0) {
      // A `#!` line only counts at the very start, so it isn't moved there.
      if (text.startsWith("#!", i)) return;
      space = "";
    } else if (closing && f.empty) space = "";
    else if (breaks || added) {
      line = depth;
      space = breaks > 1 && !closing && !f.empty ? `\n${lineBreak(depth)}` : lineBreak(depth);
    } else {
      if (i === gap ? !wantSpace : i === gap + 1 && text.charCodeAt(gap) === 32) return;
      space = " ";
    }
    if (space === "" && i === gap) return;
    out.push(text.slice(copied, gap), space);
    copied = i;
  }

  function startStatement() {
    f.nest = 0;
    start = operand = true;
    f.going = f.binding = f.module = f.decorated = f.inCase = f.generator = f.async = false;
    f.ternaries = 0;
    f.classes = null;
    f.await = f.ownAwait;
    if (f.type === CLASS) f.key = true;
  }

  /** Puts the body that starts with the token at `i` on a line of its own. */
  function startBody() {
    bodyNext = false;
    if (!holdsStatements()) return;
    f.nest++;
    f.going = false;
    wantBreak = true;
  }

  /** Ends the statement ahead of the token at `i` if the line break between them does. */
  function endLine(starts) {
    if (bodyNext) startBody();
    if (!newline || starts === NEVER) return;
    if (f.type === CLASS && f.key) {
      if (prev !== STATIC && prev !== ACCESSOR && prev !== STAR) f.going = f.async = f.generator = false;
      return;
    }
    if (!holdsStatements() && f.type !== CLASS) return;
    if (fn || head || f.classes || prev === LET) return;
    const cut = prev === RETURN || prev === BREAK || prev === YIELD;
    if (cut || (starts === ALWAYS ? !operand : complete)) startStatement();
  }

  /** Moves past the token that ends at `to`. */
  function pass(to, token, wantsOperand) {
    i = gap = to;
    breaks = 0;
    newline = false;
    prev = token;
    operand = wantsOperand;
    start = declaration = complete = asyncArrow = afterDo = wantBreak = wantSpace = bodyNext = false;
    head = null;
    f.going = true;
    f.empty = f.bare = false;
  }

  /** Moves past a comment, or anything else that isn't a token to JavaScript. */
  function passComment(to) {
    if (breaks) {
      const going = f.going && (operand || !holdsStatements());
      place(f.type >= PAREN ? f.indent : f.indent + f.nest + (f.cased ? 1 : 0) + (going ? 1 : 0), false);
    } else place(line, false);
    wantSpace = false;
    newline ||= LINE_END.test(text.slice(i, to));
    i = gap = to;
    breaks = 0;
    f.empty = false;
  }

  /** Opens a frame with the bracket or `${` that ends at `to`. */
  function open(next, to) {
    pass(to, OTHER, true);
    stack.push(f);
    f = next;
    if (f.type !== PAREN && f.type !== BRACKET) braces++;
  }

  function close() {
    const closed = f;
    if (f.type !== PAREN && f.type !== BRACKET) braces--;
    if (f.type === TEMPLATE) templates--;
    f = stack.pop();
    line = closed.close;
    return closed;
  }

  function openBrace() {
    bodyNext = false;
    endLine(ALWAYS);
    let next;
    const body = (after, { generator = false, async = false } = {}) => {
      next = frame(BLOCK, after, line, f);
      next.yield = generator;
      next.await = next.ownAwait = async;
    };
    const added = wantBreak && prev !== CASE_END;
    const isObject = !head && prev !== ARROW && prev !== SWITCH_HEAD_END && !start && !(f.classes && !operand) && !(f.type === CLASS && f.key);
    // An object's brace takes the spacing of an operand.
    if (!isObject) wantSpace = true;
    // A body's brace on a line of its own goes under the start of its head.
    place(isObject || !f.going ? indent() : line, added);
    if (isObject) {
      next = frame(OBJECT, VALUE, line, f);
      next.complete = f.module;
    } else if (head) {
      body(head.after, head);
      if (f.type === OBJECT) f.key = false;
    } else if (prev === ARROW) {
      body(VALUE, { async: asyncArrow });
      next.complete = true;
    } else if (f.classes && !operand) {
      next = frame(CLASS, f.classes.pop() ? STATEMENT : VALUE, line, f);
      if (!f.classes.length) f.classes = null;
    } else if (prev === SWITCH_HEAD_END) next = frame(SWITCH, STATEMENT, line, f);
    else if (start) {
      next = frame(BLOCK, STATEMENT, line, f);
      next.isDo = prev === DO;
    } else body(MEMBER);
    open(next, i + 1);
    start = next.type === BLOCK || next.type === SWITCH;
    wantBreak = true;
  }

  function closeBrace() {
    if (!braces) {
      wantSpace = false;
      place(0, wantBreak);
      pass(i + 1, OTHER, true);
      start = true;
      return;
    }
    // An unclosed bracket ends with the braces around it.
    while (f.type === PAREN || f.type === BRACKET) close();
    if (f.type === TEMPLATE) {
      close();
      return template(i + 1);
    }
    place(f.close, !f.bare || newline, true);
    const { after, isDo, complete: whole } = close();
    pass(i + 1, OTHER, false);
    if (after === VALUE) complete = whole;
    else {
      blockNest = f.nest;
      startStatement();
      wantBreak = true;
      prev = BLOCK_END;
      afterDo = isDo;
    }
  }

  function openParen() {
    endLine(EITHER);
    if (prev === IMPORT_WORD || prev === LET) wantSpace = false;
    place(indent(), wantBreak);
    const next = frame(PAREN, VALUE, line, f);
    if (fn) {
      next.after = PARAMS;
      next.fn = fn;
    } else if (f.key && !f.decorated) {
      next.after = PARAMS;
      next.fn = { after: f.type === CLASS ? MEMBER : VALUE, generator: f.generator, async: f.async && prev !== ASYNC };
    } else if (prev === CONTROL || prev === IF || prev === FOR || prev === WHILE) next.after = HEAD;
    else if (prev === DO_WHILE) next.after = STATEMENT;
    else if (prev === SWITCH_WORD) next.after = SWITCH_HEAD;
    next.isFor = prev === FOR;
    next.isAsync = prev === ASYNC && !newline;
    if (next.fn) {
      next.yield = next.fn.generator;
      next.await = next.ownAwait = next.fn.async;
    }
    fn = null;
    open(next, i + 1);
  }

  function closeParen() {
    wantSpace = false;
    if (f.type !== PAREN) {
      place(indent(), wantBreak);
      return pass(i + 1, OTHER, false);
    }
    place(f.close, false, true);
    const closed = close();
    pass(i + 1, OTHER, false);
    if (f.type === CLASS) f.decorated = false;
    if (closed.after === VALUE) asyncArrow = closed.isAsync;
    else if (closed.after === PARAMS) head = closed.fn;
    else if (closed.after === STATEMENT) {
      startStatement();
      wantBreak = true;
      prev = BLOCK_END;
      blockNest = -1;
    }
    else if (closed.after === SWITCH_HEAD) prev = SWITCH_HEAD_END;
    else {
      start = operand = bodyNext = true;
      wantSpace = false;
    }
  }

  /** Reads a template's text from `from`, up to its end or its next `${`. */
  function template(from) {
    for (let j = from; j < end; j++) {
      const c = text.charCodeAt(j);
      if (c === 92) j++;
      else if (c === 96) return pass(j + 1, NAME, false);
      else if (c === 36 && text.charCodeAt(j + 1) === 123) {
        open(frame(TEMPLATE, VALUE, line, f), j + 2);
        templates++;
        return;
      }
    }
    pass(end, NAME, false);
    rest = true;
  }

  function name(to) {
    let word = NAME;
    if (to - i <= LONGEST_WORD && text.charCodeAt(i) >= 97) word = WORDS.get(text.slice(i, to)) ?? NAME;
    if (prev === DOT) {
      place(indent(), wantBreak);
      return pass(to, NAME, false);
    }
    if (f.key) {
      endLine(ALWAYS);
      if (prev !== AT) f.decorated = false;
      place(indent(), wantBreak);
      if (word === ASYNC) f.async = true;
      return pass(to, word === ASYNC || word === STATIC || word === ACCESSOR ? word : NAME, false);
    }
    if (fn || prev === CLASS_WORD || prev === AT) word = NAME;

    if (word === IF && prev === ELSE) bodyNext = false;
    endLine(word === IN ? NEVER : ALWAYS);
    const before = prev;
    const starts = start;
    const inside = f.going || f.nest > 0; // so with `starts`, in the place of a statement's body
    const declares = start || declaration;
    const sameLine = !newline;
    const isCase = starts && (word === CASE || word === DEFAULT);
    if (word === ELSE && starts && f.ifs?.length) f.nest = f.ifs.pop();
    const joins = before === BLOCK_END && ((word === ELSE && f.nest === blockNest) || word === CATCH || word === FINALLY || (word === WHILE && afterDo));
    const ofDo = word === WHILE && afterDo;
    // Between two operands only a word can stand: `in`, `of`, or a module's `from`.
    if (joins || (!operand && (word === IN || (word === OF && f.isFor) || f.module))) wantSpace = true;
    // `1in a` is invalid, and a space would mend it.
    if (i === numberEnd) wantSpace = false;
    place(isCase ? f.indent : indent(), wantBreak && !joins);

    switch (word) {
      case ASYNC:
        pass(to, ASYNC, false);
        declaration = declares;
        return;
      case AWAIT:
        if (before === FOR) return keyword(to, FOR);
        // Outside a function it can be a variable, so what follows can be anything.
        if (f.await === TOP_LEVEL) return pass(to, AWAIT, true);
        if (f.await) return keyword(to, OTHER);
        break;
      case YIELD:
        if (f.yield) return keyword(to, YIELD);
        break;
      case OF:
        if (f.isFor && !operand) return keyword(to, OTHER);
        break;
      case LET:
        if (starts && inside) break;
        pass(to, LET, false);
        f.binding = wantSpace = starts || f.isFor || before === EXPORT;
        f.module = false;
        return;
      case VAR:
        keyword(to, VAR);
        f.binding = true;
        f.module = false;
        return;
      case FUNCTION:
        pass(to, OTHER, false);
        wantSpace = true;
        fn = { after: declares ? STATEMENT : VALUE, generator: false, async: before === ASYNC && sameLine };
        return;
      case CLASS_WORD:
        pass(to, CLASS_WORD, false);
        (f.classes ??= []).push(declares || f.decorated);
        return;
      case WHILE:
        return keyword(to, ofDo ? DO_WHILE : WHILE);
      case IF:
        // Those this deep or deeper are over.
        f.ifs ??= [];
        while (f.ifs.at(-1) >= f.nest) f.ifs.pop();
        f.ifs.push(f.nest);
        return keyword(to, IF);
      case CONTROL:
      case FOR:
      case SWITCH_WORD:
      case RETURN:
      case BREAK:
        return keyword(to, word);
      case CATCH:
      case ELSE:
      case FINALLY:
      case DO:
      case TRY:
        keyword(to, word === CATCH ? CONTROL : word);
        start = true;
        bodyNext = word === ELSE;
        return;
      case DEBUGGER:
        pass(to, OTHER, false);
        complete = true;
        return;
      case CASE:
        keyword(to, OTHER);
        f.inCase = starts;
        return;
      case DEFAULT:
        keyword(to, OTHER);
        if (before === EXPORT) {
          declaration = true;
          f.module = false;
        } else f.inCase = starts;
        return;
      case EXPORT:
        keyword(to, EXPORT);
        declaration = true;
        f.module = starts;
        return;
      case IMPORT:
        keyword(to, IMPORT_WORD);
        f.module = starts;
        return;
      case OPERATOR:
      case IN:
        return keyword(to, OTHER);
    }
    pass(to, NAME, false);
    complete = (before === BREAK && sameLine) || (f.binding && (before === VAR || before === LET || before === COMMA));
    asyncArrow = before === ASYNC && sameLine;
  }

  /** Moves past a word that an operand, or what it governs, follows. */
  function keyword(to, token) {
    pass(to, token, true);
    wantSpace = true;
  }

  /** An operator that joins the operand ahead of it, if there is one, to the next. */
  function joiner(to, starts = NEVER) {
    endLine(starts);
    const joins = !operand;
    wantSpace ||= joins;
    place(indent(), wantBreak);
    pass(to, OTHER, true);
    wantSpace = joins;
  }

  /** A token with nothing more to it. */
  function plain(to, starts, wantsOperand) {
    endLine(starts);
    place(indent(), wantBreak);
    pass(to, OTHER, wantsOperand);
  }

  while (i < end && !rest) {
    let c = text.charCodeAt(i);
    while (isSpace(c)) {
      if (c === 10 || (c === 13 && text.charCodeAt(i + 1) !== 10)) breaks++;
      c = text.charCodeAt(++i);
    }
    if (i >= end) break;
    if (breaks) newline = true;

    if (isWideSpace(c)) {
      passComment(i + 1);
      continue;
    }
    const to = nameEnd(text, i);
    if (to > i && !isDigit(c)) {
      name(to);
      continue;
    }

    const next = text.charCodeAt(i + 1);
    switch (c) {
      case 123: // {
        openBrace();
        break;
      case 125: // }
        closeBrace();
        break;
      case 40: // (
        openParen();
        break;
      case 41: // )
        closeParen();
        break;
      case 91: // [
        endLine(EITHER);
        place(indent(), wantBreak);
        open(frame(BRACKET, VALUE, line, f), i + 1);
        break;
      case 93: // ]
        wantSpace = false;
        if (f.type === BRACKET) {
          place(f.close, false, true);
          close();
          pass(i + 1, OTHER, false);
        } else plain(i + 1, NEVER, false);
        break;

      case 59: { // ;
        const alone = breaks > 0 && gap > 0;
        if (alone) f.going = false;
        wantSpace = false;
        place(indent(), wantBreak && prev !== BLOCK_END && prev !== COMMA);
        pass(i + 1, OTHER, true);
        if (f.type === PAREN || f.type === BRACKET || f.type === TEMPLATE) {
          wantSpace = true;
          break;
        }
        startStatement();
        if (f.type === OBJECT) f.key = true;
        // Code without semicolons puts one ahead of a `[` or `(`.
        wantBreak = !alone;
        break;
      }
      case 44: // ,
        wantSpace = false;
        plain(i + 1, NEVER, true);
        wantSpace = true;
        prev = COMMA;
        f.await = f.ownAwait;
        if (f.type === OBJECT) {
          f.key = wantBreak = true;
          f.going = f.generator = f.async = false;
        } else if (holdsStatements()) wantBreak = !f.inCase && !f.module;
        break;
      case 58: { // :
        const names = f.type === OBJECT && f.key;
        if (!names && f.ternaries) {
          f.ternaries--;
          joiner(i + 1);
          break;
        }
        wantSpace = false;
        plain(i + 1, NEVER, true);
        if (names) f.key = false;
        else if (holdsStatements()) {
          const { inCase } = f;
          const { nest } = f;
          startStatement();
          if (!inCase) f.nest = nest;
          else {
            f.cased = f.type === SWITCH;
            wantBreak = true;
            prev = CASE_END;
          }
        } else break;
        wantSpace = true;
        break;
      }
      case 63: // ?
        if (next === 46 && !isDigit(text.charCodeAt(i + 2))) {
          wantSpace = false;
          plain(i + 2, NEVER, false);
          prev = DOT;
        } else if (next === 63) joiner(joinerEnd(text, i));
        else {
          joiner(i + 1);
          f.ternaries++;
        }
        break;

      case 34: // "
      case 39: // '
        if (f.module && prev === NAME) wantSpace = true;
        plain(stringEnd(text, i), ALWAYS, false);
        complete = f.module;
        break;
      case 96: // `
        endLine(EITHER);
        place(indent(), wantBreak);
        template(i + 1);
        break;
      case 47: { // /
        if (next === 47) {
          passComment(lineEnd(text, i));
          break;
        }
        if (next === 42) {
          const at = text.indexOf("*/", i + 2);
          passComment(at < 0 ? end : at + 2);
          break;
        }
        endLine(EITHER);
        if (!operand) {
          joiner(joinerEnd(text, i));
          break;
        }
        // In a script `await` can be a variable, and this a division. Both
        // are rare, so nothing after it is touched.
        if (prev === AWAIT) {
          place(indent(), wantBreak);
          rest = true;
          break;
        }
        // One its line cuts short can't be read, nor can what follows on the line.
        const to = regexEnd(text, i);
        plain(to < 0 ? lineEnd(text, i) : to, NEVER, false);
        break;
      }

      case 46: // .
        if (isDigit(next)) {
          NUMBER.lastIndex = i;
          NUMBER.test(text);
          plain(NUMBER.lastIndex, ALWAYS, false);
          numberEnd = i;
        } else if (next === 46 && text.charCodeAt(i + 2) === 46) {
          plain(i + 3, NEVER, true);
          f.key = false;
        } else {
          wantSpace = false;
          plain(i + 1, NEVER, false);
          prev = DOT;
        }
        break;
      case 61: // =
        if (next === 62) {
          const isAsync = asyncArrow;
          joiner(i + 2);
          prev = ARROW;
          asyncArrow = isAsync;
          if (isAsync) f.await = true;
        } else {
          joiner(joinerEnd(text, i));
          f.key = false;
        }
        break;
      case 43: // +
      case 45: // -
        if (next !== c) joiner(joinerEnd(text, i), EITHER);
        else if (c === 45 && text.charCodeAt(i + 2) === 62) {
          // At the start of a line, `-->` starts a comment in a script. So a
          // line break is never put ahead of one.
          if (newline) passComment(lineEnd(text, i));
          else {
            wantBreak = bodyNext = false;
            plain(i + 2, NEVER, operand);
          }
        } else plain(i + 2, ALWAYS, operand || newline);
        break;
      case 60: // <
        if (!text.startsWith("<!--", i)) joiner(joinerEnd(text, i));
        else {
          // In a script this starts a comment, but in a module `a<!--b` is an
          // expression. Where the two lead to different places, nothing after
          // it is touched.
          const to = lineEnd(text, i);
          if (!operand && /["'`/(){}[\]]/.test(text.slice(i, to))) {
            place(indent(), false);
            rest = true;
          } else passComment(to);
        }
        break;
      case 42: { // *
        const names = fn || f.key;
        if (!names && !operand) {
          joiner(joinerEnd(text, i));
          break;
        }
        const module = prev === IMPORT_WORD || prev === EXPORT;
        if (fn || prev === YIELD) wantSpace = false;
        endLine(f.type === CLASS ? EITHER : NEVER);
        if (fn) fn.generator = true;
        else if (f.key) f.generator = true;
        place(indent(), wantBreak);
        pass(i + 1, names ? STAR : OTHER, !names);
        wantSpace = module;
        break;
      }
      case 33: // !
        if (next === 61) joiner(joinerEnd(text, i));
        else plain(i + 1, ALWAYS, true);
        break;
      case 126: // ~
        plain(i + 1, ALWAYS, true);
        break;
      case 64: { // @
        const declares = start || declaration;
        plain(i + 1, ALWAYS, true);
        prev = AT;
        f.decorated = f.key || declares;
        break;
      }
      case 35: { // #
        if (i === 0 && next === 33) {
          passComment(lineEnd(text, i));
          break;
        }
        const to = nameEnd(text, i + 1);
        plain(to, ALWAYS, false);
        break;
      }
      default:
        if (isDigit(c)) {
          NUMBER.lastIndex = i;
          NUMBER.test(text);
          plain(NUMBER.lastIndex, ALWAYS, false);
          numberEnd = i;
        } else if (c === 92) plain(i + 1, NEVER, true);
        else joiner(joinerEnd(text, i));
    }
  }

  out.push(text.slice(copied, templates || rest ? end : gap));
  return out.join("");
}
