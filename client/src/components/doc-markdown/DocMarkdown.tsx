/* DocMarkdown — renders an UNTRUSTED repository doc (Project Context preview).
   - Raw HTML is shown as escaped text: react-markdown 9 turns `raw` nodes into
     text when no rehype-raw plugin is used, so none is added here.
   - Nothing referenced by the doc is fetched: images never become <img>; an
     http(s) image is a text link, anything else plain text.
   - Links keep only relative / http(s) / mailto targets and open with
     rel="noopener noreferrer nofollow". */
"use client";

import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { useTranslations } from "next-intl";
import { docUrlTransform, isHttpUrl } from "./helpers";
import { s } from "./styles";

const LINK_REL = "noopener noreferrer nofollow";

/**
 * `codeTone` (opt-in): "accent" renders inline code as accent-blue monospace on
 * a faint blue chip (onboarding tour prose); default keeps the grey chip.
 */
export function DocMarkdown({
  children,
  codeTone = "default",
}: {
  children?: string | null;
  codeTone?: "default" | "accent";
}) {
  const t = useTranslations("context");
  if (!children) return null;
  const codeStyle = codeTone === "accent" ? s.codeAccent : s.code;
  return (
    <div className="dd-md" style={s.root}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        urlTransform={docUrlTransform}
        components={{
          img: ({ alt, src }) => {
            const label = alt ? t("doc.imageAlt", { alt }) : t("doc.image");
            return isHttpUrl(src) ? (
              <a href={src} target="_blank" rel={LINK_REL} className="mono" style={s.link}>
                {label} ({src})
              </a>
            ) : (
              <span className="mono" style={s.image}>
                {label}
              </span>
            );
          },
          p: ({ children }) => <p style={s.p}>{children}</p>,
          pre: ({ children }) => <pre style={s.pre}>{children}</pre>,
          code: ({ children }) => (
            <code className="mono" style={codeStyle}>
              {children}
            </code>
          ),
          a: ({ children, href }) => (
            <a href={href || undefined} target="_blank" rel={LINK_REL} style={s.link}>
              {children}
            </a>
          ),
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}

export default DocMarkdown;
