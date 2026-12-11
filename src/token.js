// Splits text into the words that the lexicon is matched on.
//
// A word is a run of letters, a number is a run of digits (with a dot or comma
// between two digits kept inside it, and "50 000" read as one number), and
// every Chinese or Japanese character is a word of its own. Everything else
// separates words. Used by the rule loader on the rule files and at run time
// on unmasked text, so both are split the same way.
//
// Offsets are JavaScript string indices. Where the Rust crate counts UTF-8
// bytes (the length of a word before "$"), bytes are counted too. Linear in
// the length of the text. Internal: not part of the public API.

import unicode from "./unicode.js";

let starts;
let ends;

function table() {
  starts = [];
  ends = [];
  for (const entry of unicode.alnum.split(",")) {
    const [lo, len] = entry.split("-");
    const a = parseInt(lo, 36);
    starts.push(a);
    ends.push(len === undefined ? a : a + parseInt(len, 36));
  }
}

/** As Rust's `char::is_alphanumeric` (Alphabetic or Numeric), from the bundled table. */
export function isAlphanumeric(cp) {
  if (cp < 0x80) return (cp >= 0x30 && cp <= 0x39) || (cp >= 0x41 && cp <= 0x5a) || (cp >= 0x61 && cp <= 0x7a);
  if (!starts) table();
  let lo = 0;
  let hi = starts.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (cp < starts[mid]) hi = mid - 1;
    else if (cp > ends[mid]) lo = mid + 1;
    else return true;
  }
  return false;
}

/** As Rust's `char::is_whitespace`: the White_Space property. */
export function isWhitespace(cp) {
  return (
    (cp >= 0x09 && cp <= 0x0d) ||
    cp === 0x20 ||
    cp === 0x85 ||
    cp === 0xa0 ||
    cp === 0x1680 ||
    (cp >= 0x2000 && cp <= 0x200a) ||
    cp === 0x2028 ||
    cp === 0x2029 ||
    cp === 0x202f ||
    cp === 0x205f ||
    cp === 0x3000
  );
}

/** UTF-8 length of a code point; a lone surrogate counts as U+FFFD, three bytes. */
export const utf8Length = (cp) => (cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4);

/** Emoji and pictographs: one word each, so that rules can name them. */
export const isEmoji = (cp) => (cp >= 0x1f300 && cp <= 0x1faff) || (cp >= 0x2600 && cp <= 0x27bf) || (cp >= 0x1f000 && cp <= 0x1f2ff);

/** Chinese characters, kana and the CJK compatibility block: one word each. */
export function isHan(cp) {
  return (
    (cp >= 0x3040 && cp <= 0x30ff) || // Hiragana, Katakana
    (cp >= 0x3400 && cp <= 0x4dbf) || // CJK Extension A
    (cp >= 0x4e00 && cp <= 0x9fff) || // CJK Unified Ideographs
    (cp >= 0xf900 && cp <= 0xfaff) || // CJK Compatibility Ideographs
    (cp >= 0x20000 && cp <= 0x3134f) // CJK Extensions B to G
  );
}

/** True when any character of `s` is Chinese or Japanese. */
export function hasHan(s) {
  for (const ch of s) if (isHan(ch.codePointAt(0))) return true;
  return false;
}

const isDigit = (cp) => cp >= 0x30 && cp <= 0x39;

const isLetter = (cp) => !isDigit(cp) && !isHan(cp) && !isEmoji(cp) && isAlphanumeric(cp);

/** A combining mark that belongs to the letter before it (Devanagari vowel signs and the like). */
function isMark(cp) {
  return (
    ((cp >= 0x0300 && cp <= 0x036f) ||
      (cp >= 0x0483 && cp <= 0x0489) ||
      (cp >= 0x0591 && cp <= 0x05c7) ||
      (cp >= 0x0610 && cp <= 0x061a) ||
      (cp >= 0x064b && cp <= 0x065f) ||
      (cp >= 0x0900 && cp <= 0x0dff) ||
      (cp >= 0x1ab0 && cp <= 0x1aff) ||
      (cp >= 0x1dc0 && cp <= 0x1dff) ||
      (cp >= 0x20d0 && cp <= 0x20ff) ||
      (cp >= 0xfe20 && cp <= 0xfe2f)) &&
    !isAlphanumeric(cp)
  );
}

const BREAKS = new Set([0x2e, 0x21, 0x3f, 0x3b, 0x0a, 0x0d, 0x2026, 0x3002, 0xff01, 0xff1f, 0xff1b, 0x7c]);
const isBreak = (cp) => BREAKS.has(cp);

const CURRENCY = new Set([..."$€£¥₽₹₩₺₴₸₦฿₱₫₪₿￥＄元块円"].map((c) => c.codePointAt(0)));

/** Signs written next to a sum of money. */
export const isCurrencySign = (cp) => CURRENCY.has(cp);

const QUIET = new Set([0x27, 0x2019, 0x2d, 0x2010, 0x2011, 0x25, 0x2f]);

/** Characters between two words that do not make a pause. */
const isQuiet = (cp) => isWhitespace(cp) || QUIET.has(cp) || isCurrencySign(cp);

/** Does `text` hold exactly three ASCII digits from index `at`? */
function thousands(text, at) {
  if (at + 3 > text.length) return false;
  for (let k = at; k < at + 3; k++) if (!isDigit(text.charCodeAt(k))) return false;
  return !isDigit(text.charCodeAt(at + 3));
}

// Common traditional Chinese characters and their simplified forms: rules are
// written in simplified Chinese, and text in traditional characters is read
// in simplified.
const TRADITIONAL = "來係個們備傭傳債價億儘優內兩冊凍別劃劇動務勝勵匯區協參員問單嗎嚴圍團報場塊墊壞夢媽學實審寫寶專對導屬島師帳帶幣幫幾廣張後從愛態應懷戀戰戲戶掃撥擁擊擔據敗數時會東條業構樂標樣機檢權歡歷歸況準漲濟灣為無熱燈爭爾狀獎獨獲獻現瑪環璽產畫異當療發盜盡監盤眾硃確碼礎禍禮稅稱穀穩窮竊競筆節範簡簽糧紀約紅紙級細終組結絕絡給統絲綁經綜綠維網緊線緣編練縣縮總績織繫繼續罰罵罷羅習聖聞聯聲職聽肅脅脫腦膽臉臺與興舉舊艙艱莊華萬葉著蓋藥蘇蘭處號虧蟲術衛衝裏補裡製複襲見規視親覺覽觀觸訂計訊討訓記訪設許診註詐詞試話該詳誇誌認語誠誤說誰課調談請論諸諾謀謊講謝證識譜譯議護讀變讓讚豐豬貓貝負財貢貧貨販貪責貴買貸費貿賀資賓賞賠賣質賬賴賺購賽贈贊贏趕趨跡蹤軍軟較載輕輛輩輪輯輸轉辦辭農這連進遊運過達違遙遞遠適遲選遺還邊郵鄉鄰醫釋針鈔鈴銀銅銷鋪錄錢錦錯錶鍵鍾鎊鎖鎮鏈鏡鐘鐵鑽長門閃閉開閒間閣閱闆關陳陽隊際隨險隱隻雙雜雞離難雲電霧靈靜韓響頁頂項順須預頓領頭頻顆題額顏願類顧顯風飛飯飲飾餘館馬駭騎騙騷驅驗驚骯體髮鬆鬥鬧魚魯鮮鳥麗麼黃點黨齊齒齡龍";
const SIMPLIFIED = "来系个们备佣传债价亿尽优内两册冻别划剧动务胜励汇区协参员问单吗严围团报场块垫坏梦妈学实审写宝专对导属岛师账带币帮几广张后从爱态应怀恋战戏户扫拨拥击担据败数时会东条业构乐标样机检权欢历归况准涨济湾为无热灯争尔状奖独获献现玛环玺产画异当疗发盗尽监盘众朱确码础祸礼税称谷稳穷窃竞笔节范简签粮纪约红纸级细终组结绝络给统丝绑经综绿维网紧线缘编练县缩总绩织系继续罚骂罢罗习圣闻联声职听肃胁脱脑胆脸台与兴举旧舱艰庄华万叶着盖药苏兰处号亏虫术卫冲里补里制复袭见规视亲觉览观触订计讯讨训记访设许诊注诈词试话该详夸志认语诚误说谁课调谈请论诸诺谋谎讲谢证识谱译议护读变让赞丰猪猫贝负财贡贫货贩贪责贵买贷费贸贺资宾赏赔卖质账赖赚购赛赠赞赢赶趋迹踪军软较载轻辆辈轮辑输转办辞农这连进游运过达违遥递远适迟选遗还边邮乡邻医释针钞铃银铜销铺录钱锦错表键钟镑锁镇链镜钟铁钻长门闪闭开闲间阁阅板关陈阳队际随险隐只双杂鸡离难云电雾灵静韩响页顶项顺须预顿领头频颗题额颜愿类顾显风飞饭饮饰余馆马骇骑骗骚驱验惊肮体发松斗闹鱼鲁鲜鸟丽么黄点党齐齿龄龙";
let simple;

/** The simplified form of a traditional Chinese character; any other character as it is. */
export function simplified(ch) {
  if (!simple) {
    simple = new Map();
    const t = [...TRADITIONAL];
    const s = [...SIMPLIFIED];
    for (let i = 0; i < t.length; i++) simple.set(t[i], s[i]);
  }
  return simple.get(ch) ?? ch;
}

/** Folds the letters that two spellings of a word differ by ("ё" and "е"). */
const fold = (word) => (word.includes("ё") ? word.replaceAll("ё", "е") : word);

/** The code point at index `i` of `text`, or -1 past the end. */
function codeAt(text, i) {
  if (i >= text.length) return -1;
  return text.codePointAt(i);
}

/** The code point that ends just before index `i`, or -1 at the start. */
function codeBefore(text, i) {
  if (i <= 0) return -1;
  const c = text.charCodeAt(i - 1);
  if (c >= 0xdc00 && c <= 0xdfff && i >= 2) {
    const h = text.charCodeAt(i - 2);
    if (h >= 0xd800 && h <= 0xdbff) return ((h - 0xd800) << 10) + (c - 0xdc00) + 0x10000;
  }
  return c;
}

const width = (cp) => (cp > 0xffff ? 2 : 1);
const isSpace = (cp) => cp === 0x20 || cp === 0xa0;

/** The first character at or after `at` that is not a space, with at most one space skipped; -1 for none. */
function nextChar(text, at) {
  const c = codeAt(text, at);
  return isSpace(c) ? codeAt(text, at + 1) : c;
}

/** The last character before `at` that is not a space, with at most one space skipped; -1 for none. */
function prevChar(text, at) {
  const c = codeBefore(text, at);
  return isSpace(c) ? codeBefore(text, at - 1) : c;
}

const isX = (cp) => cp === 0x78 || cp === 0x445 || cp === 0xd7 || cp === 0x58; // x х × X
const lone = (cp) => cp < 0 || !isAlphanumeric(cp);

/**
 * The words and numbers of `text`, in order: `{ text, start, end, number,
 * money, percent, mult, afterBreak, afterPause }`, with string-index offsets.
 */
export function tokens(text) {
  const out = [];
  let broken = false;
  let paused = false;
  const n = text.length;
  let i = 0;
  while (i < n) {
    const at = i;
    const c = text.codePointAt(i);
    i += width(c);
    if (isHan(c) || isEmoji(c)) {
      out.push({
        text: simplified(String.fromCodePoint(c)),
        start: at,
        end: i,
        number: false,
        money: false,
        percent: false,
        mult: false,
        afterBreak: broken,
        afterPause: broken || paused,
      });
      broken = false;
      paused = false;
    } else if (isDigit(c)) {
      let end = i;
      while (end < n) {
        const next = text.charCodeAt(end);
        if (isDigit(next)) {
          end += 1;
        } else if ((next === 0x2e || next === 0x2c) && isDigit(text.charCodeAt(end + 1))) {
          end += 1;
        } else if ((next === 0x20 || next === 0xa0 || next === 0x202f) && thousands(text, end + 1)) {
          end += 1;
        } else {
          break;
        }
      }
      i = end;
      const before = prevChar(text, at);
      const after = nextChar(text, end);
      const gluedBefore = codeBefore(text, at);
      const gluedAfter = codeAt(text, end);
      const mult =
        (isX(gluedBefore) && lone(codeBefore(text, at - width(gluedBefore)))) ||
        (isX(gluedAfter) && lone(codeAt(text, end + width(gluedAfter))));
      out.push({
        text: text.slice(at, end),
        start: at,
        end,
        number: true,
        money: isCurrencySign(before) || isCurrencySign(after),
        percent: after === 0x25 || after === 0xff05,
        mult,
        afterBreak: broken,
        afterPause: broken || paused,
      });
      broken = false;
      paused = false;
    } else if (isLetter(c)) {
      let end = i;
      let bytes = utf8Length(c);
      while (end < n) {
        const next = text.codePointAt(end);
        if (isLetter(next) || isMark(next)) {
          end += width(next);
          bytes += utf8Length(next);
        } else {
          break;
        }
      }
      i = end;
      // "R$", "US$", "C$": a currency sign, not a word.
      if (bytes <= 3 && text.charCodeAt(end) === 0x24) continue;
      out.push({
        text: fold(text.slice(at, end)),
        start: at,
        end,
        number: false,
        money: false,
        percent: false,
        mult: false,
        afterBreak: broken,
        afterPause: broken || paused,
      });
      broken = false;
      paused = false;
    } else if (isBreak(c)) {
      broken = true;
    } else if (!isQuiet(c) && !isMark(c)) {
      paused = true;
    }
  }
  return out;
}
