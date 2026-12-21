import Link from "next/link";
import { FileText, ChevronDown, CheckCircle2 } from "lucide-react";
import { sanitizeHref, sanitizePlainText, type CmsBlock } from "@/lib/cms/blocks";

function SafeLinkButton({
  href,
  label,
  className,
}: {
  href: string;
  label: string;
  className: string;
}) {
  const safe = sanitizeHref(href) ?? "/contact";
  const isExternal = safe.startsWith("http://") || safe.startsWith("https://");
  if (isExternal) {
    return (
      <a href={safe} target="_blank" rel="noopener noreferrer" className={className}>
        {label}
      </a>
    );
  }
  return (
    <Link href={safe} className={className}>
      {label}
    </Link>
  );
}

export function CmsBlockRenderer({ blocks }: { blocks: CmsBlock[] }) {
  if (!Array.isArray(blocks) || blocks.length === 0) return null;

  return (
    <div className="space-y-0">
      {blocks.map((block, index) => {
        const key = block.id || `block-${index}`;
        if (block.type === "hero") {
          const p = block.props;
          const img = p.imageUrl && ((p.imageUrl.startsWith("/") && !p.imageUrl.startsWith("//")) || p.imageUrl.startsWith("https://"))
            ? p.imageUrl
            : "";
          return (
            <section
              key={key}
              className="relative overflow-hidden bg-[#183451] px-6 py-16 text-white md:py-24"
            >
              {img && (
                <img
                  src={img}
                  alt={sanitizePlainText(p.imageAlt, 200)}
                  className="absolute inset-0 h-full w-full object-cover opacity-20"
                />
              )}
              <div className="relative z-10 mx-auto max-w-4xl text-center">
                <h1 className="font-heading text-3xl font-bold leading-tight md:text-5xl">
                  {sanitizePlainText(p.title, 160)}
                </h1>
                {p.subtitle && (
                  <p className="mx-auto mt-4 max-w-2xl text-base leading-relaxed text-white/85 md:text-lg">
                    {sanitizePlainText(p.subtitle, 400)}
                  </p>
                )}
                {p.ctaText && p.ctaLink && (
                  <div className="mt-8">
                    <SafeLinkButton
                      href={p.ctaLink}
                      label={sanitizePlainText(p.ctaText, 80)}
                      className="inline-flex min-h-[44px] items-center justify-center rounded-lg bg-[#c59b27] px-6 py-3 text-base font-semibold text-[#172b40] transition-colors hover:bg-[#d4af37]"
                    />
                  </div>
                )}
              </div>
            </section>
          );
        }

        if (block.type === "features") {
          const p = block.props;
          return (
            <section key={key} className="bg-[#f3f6fa] px-6 py-14">
              <div className="mx-auto max-w-6xl">
                {p.heading && (
                  <h2 className="mb-8 text-center font-heading text-2xl font-bold text-[#183451] md:text-3xl">
                    {sanitizePlainText(p.heading, 140)}
                  </h2>
                )}
                <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
                  {p.items.map((item, i) => (
                    <div key={`${key}-f-${i}`} className="rounded-xl border border-slate-200 bg-white p-6">
                      <CheckCircle2 className="mb-3 h-5 w-5 text-[#c59b27]" aria-hidden="true" />
                      <h3 className="text-lg font-semibold text-[#172b40]">
                        {sanitizePlainText(item.title, 100)}
                      </h3>
                      {item.description && (
                        <p className="mt-2 text-sm leading-relaxed text-slate-600">
                          {sanitizePlainText(item.description, 300)}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </section>
          );
        }

        if (block.type === "content") {
          const p = block.props;
          const img = p.imageUrl && ((p.imageUrl.startsWith("/") && !p.imageUrl.startsWith("//")) || p.imageUrl.startsWith("https://"))
            ? p.imageUrl
            : "";
          return (
            <section key={key} className="bg-white px-6 py-14">
              <div
                className={`mx-auto flex max-w-6xl flex-col items-center gap-10 ${
                  img ? (p.imagePosition === "left" ? "lg:flex-row-reverse" : "lg:flex-row") : ""
                }`}
              >
                <div className={img ? "w-full lg:w-1/2" : "w-full max-w-3xl"}>
                  {p.heading && (
                    <h2 className="mb-4 font-heading text-2xl font-bold text-[#183451] md:text-3xl">
                      {sanitizePlainText(p.heading, 160)}
                    </h2>
                  )}
                  <div className="whitespace-pre-wrap text-base leading-relaxed text-slate-700">
                    {sanitizePlainText(p.body, 8000)}
                  </div>
                </div>
                {img && (
                  <div className="w-full overflow-hidden rounded-xl border border-slate-200 lg:w-1/2">
                    <img
                      src={img}
                      alt={sanitizePlainText(p.imageAlt || p.heading || "School image", 200)}
                      loading="lazy"
                      className="aspect-video w-full object-cover"
                    />
                  </div>
                )}
              </div>
            </section>
          );
        }

        if (block.type === "cta") {
          const p = block.props;
          return (
            <section key={key} className="bg-[#183451] px-6 py-14 text-center text-white">
              <div className="mx-auto max-w-3xl">
                <h2 className="font-heading text-2xl font-bold md:text-3xl">
                  {sanitizePlainText(p.title, 160)}
                </h2>
                {p.body && (
                  <p className="mx-auto mt-3 max-w-xl text-base text-white/85">
                    {sanitizePlainText(p.body, 400)}
                  </p>
                )}
                <div className="mt-6">
                  <SafeLinkButton
                    href={p.buttonLink}
                    label={sanitizePlainText(p.buttonText, 80)}
                    className="inline-flex min-h-[44px] items-center justify-center rounded-lg bg-[#c59b27] px-6 py-3 text-base font-semibold text-[#172b40] transition-colors hover:bg-[#d4af37]"
                  />
                </div>
              </div>
            </section>
          );
        }

        if (block.type === "image") {
          const p = block.props;
          return (
            <section key={key} className="bg-white px-6 py-10">
              <figure className="mx-auto max-w-4xl">
                <img
                  src={p.imageUrl}
                  alt={sanitizePlainText(p.imageAlt, 200)}
                  loading="lazy"
                  className="w-full rounded-xl border border-slate-200 object-cover"
                />
                {p.caption && (
                  <figcaption className="mt-2 text-center text-sm text-slate-600">
                    {sanitizePlainText(p.caption, 300)}
                  </figcaption>
                )}
              </figure>
            </section>
          );
        }

        if (block.type === "gallery") {
          const p = block.props;
          return (
            <section key={key} className="bg-[#f3f6fa] px-6 py-14">
              <div className="mx-auto max-w-6xl">
                {p.heading && (
                  <h2 className="mb-6 font-heading text-2xl font-bold text-[#183451]">
                    {sanitizePlainText(p.heading, 140)}
                  </h2>
                )}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {p.items.map((item, i) => (
                    <figure key={`${key}-g-${i}`} className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                      <img
                        src={item.imageUrl}
                        alt={sanitizePlainText(item.imageAlt, 200)}
                        loading="lazy"
                        className="aspect-[4/3] w-full object-cover"
                      />
                      {item.caption && (
                        <figcaption className="p-3 text-sm text-slate-700">
                          {sanitizePlainText(item.caption, 240)}
                        </figcaption>
                      )}
                    </figure>
                  ))}
                </div>
              </div>
            </section>
          );
        }

        if (block.type === "faq") {
          const p = block.props;
          return (
            <section key={key} className="bg-white px-6 py-14">
              <div className="mx-auto max-w-3xl">
                {p.heading && (
                  <h2 className="mb-6 font-heading text-2xl font-bold text-[#183451]">
                    {sanitizePlainText(p.heading, 140)}
                  </h2>
                )}
                <div className="space-y-3">
                  {p.items.map((item, i) => (
                    <details
                      key={`${key}-q-${i}`}
                      className="group rounded-xl border border-slate-200 bg-[#f3f6fa]/60 p-4"
                    >
                      <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-base font-semibold text-[#172b40]">
                        <span>{sanitizePlainText(item.question, 240)}</span>
                        <ChevronDown className="h-4 w-4 shrink-0 text-slate-500 transition-transform group-open:rotate-180" />
                      </summary>
                      <p className="mt-3 text-sm leading-relaxed text-slate-700">
                        {sanitizePlainText(item.answer, 1500)}
                      </p>
                    </details>
                  ))}
                </div>
              </div>
            </section>
          );
        }

        if (block.type === "document") {
          const p = block.props;
          return (
            <section key={key} className="bg-[#f3f6fa] px-6 py-12">
              <div className="mx-auto max-w-4xl">
                {p.heading && (
                  <h2 className="mb-4 font-heading text-2xl font-bold text-[#183451]">
                    {sanitizePlainText(p.heading, 140)}
                  </h2>
                )}
                <ul className="space-y-2">
                  {p.items.map((doc, i) => {
                    const safe = sanitizeHref(doc.url) ?? "#";
                    return (
                      <li
                        key={`${key}-d-${i}`}
                        className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white px-4 py-3"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <FileText className="h-5 w-5 shrink-0 text-[#183451]" aria-hidden="true" />
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-[#172b40]">
                              {sanitizePlainText(doc.title, 160)}
                            </p>
                            {doc.meta && (
                              <p className="text-xs text-slate-500">{sanitizePlainText(doc.meta, 100)}</p>
                            )}
                          </div>
                        </div>
                        <a
                          href={safe}
                          target={safe.startsWith("http") ? "_blank" : undefined}
                          rel={safe.startsWith("http") ? "noopener noreferrer" : undefined}
                          className="shrink-0 rounded-lg border border-[#183451] px-3 py-1.5 text-sm font-medium text-[#183451] hover:bg-[#183451] hover:text-white"
                        >
                          Open
                        </a>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </section>
          );
        }

        return null;
      })}
    </div>
  );
}
