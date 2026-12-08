/* Pure helpers for InlineCodeText: split a one-line model text into plain and
   inline-code parts. Only single backticks are recognised; no links, HTML or
   other Markdown — React renders every part as escaped text. */

export interface TextPart {
  code: boolean;
  text: string;
}

/**
 * `a \`b\` c` → plain "a ", code "b", plain " c". An unmatched or empty pair of
 * backticks stays as literal text. Linear scan.
 */
export function splitInlineCode(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let plain = "";
  let i = 0;
  while (i < text.length) {
    if (text[i] === "`") {
      const close = text.indexOf("`", i + 1);
      if (close > i + 1) {
        if (plain) parts.push({ code: false, text: plain });
        plain = "";
        parts.push({ code: true, text: text.slice(i + 1, close) });
        i = close + 1;
        continue;
      }
    }
    plain += text[i];
    i += 1;
  }
  if (plain) parts.push({ code: false, text: plain });
  return parts;
}
