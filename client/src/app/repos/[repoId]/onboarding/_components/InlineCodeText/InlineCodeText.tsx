/* InlineCodeText — a one-line model description (reason / why / task title)
   with `inline code` shown as code. Repository-derived text: only backtick
   spans are interpreted, everything is rendered as escaped React text. */
"use client";

import { splitInlineCode } from "./helpers";
import { s } from "./styles";

export function InlineCodeText({ text }: { text: string }) {
  return (
    <>
      {splitInlineCode(text).map((part, i) =>
        part.code ? (
          // Parts of one immutable string, never reordered.
          <code key={i} className="mono" style={s.code}>
            {part.text}
          </code>
        ) : (
          <span key={i}>{part.text}</span>
        ),
      )}
    </>
  );
}

export default InlineCodeText;
