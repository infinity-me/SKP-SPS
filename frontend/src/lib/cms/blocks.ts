import { z } from "zod";

export const RESERVED_SLUGS = new Set([
  "admin", "staff", "api", "auth", "login", "signup", "dashboard", "student", "teacher", "parent",
  "cms", "management", "settings", "about", "principal", "academics", "faculty", "facilities",
  "school-life", "clubs", "scholarships", "admission", "prospectus", "visit", "fees", "pay-fees",
  "notices", "circulars", "calendar", "rules", "gallery", "toppers", "achievements", "disclosures",
  "policies", "faq", "contact", "alumni", "careers", "apply-teacher", "store", "profile", "search",
  "sitemap", "robots", "favicon", "manifest", "brand", "images",
]);

/** Safe URL validator: allows relative single-slash paths, https://, http://, mailto:, tel: ONLY. */
export function sanitizeHref(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) return null;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//") && !trimmed.includes("\\")) return trimmed;
  if (trimmed.startsWith("#")) return trimmed;
  try {
    const u = new URL(trimmed);
    if (["https:", "http:", "mailto:", "tel:"].includes(u.protocol)) return u.toString();
  } catch {
    return null;
  }
  return null;
}

/** Plain text sanitizer: strips tags/scripts/null bytes without executing arbitrary editor HTML. */
export function sanitizePlainText(raw: unknown, maxLen = 8000): string {
  if (typeof raw !== "string") return "";
  return raw
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<[^>]+>/g, "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim()
    .slice(0, maxLen);
}

const SafeLinkSchema = z
  .string()
  .trim()
  .max(500)
  .refine((v) => v === "" || sanitizeHref(v) !== null, {
    message: "Link must start with /, https://, mailto:, or tel: (no javascript: or data: links).",
  });

const SafeImgSchema = z
  .string()
  .trim()
  .max(600)
  .refine((v) => v === "" || (v.startsWith("/") && !v.startsWith("//")) || /^https:\/\//i.test(v), {
    message: "Image URL must be a local / path or https:// URL.",
  });

export const CmsBlockSchema = z.discriminatedUnion("type", [
  z.object({
    id: z.string().min(1).max(64),
    type: z.literal("hero"),
    props: z.object({
      title: z.string().trim().min(1).max(160),
      subtitle: z.string().trim().max(400).default(""),
      ctaText: z.string().trim().max(80).default(""),
      ctaLink: SafeLinkSchema.default(""),
      imageUrl: SafeImgSchema.default(""),
      imageAlt: z.string().trim().max(200).default(""),
    }),
  }),
  z.object({
    id: z.string().min(1).max(64),
    type: z.literal("features"),
    props: z.object({
      heading: z.string().trim().max(140).default(""),
      items: z
        .array(
          z.object({
            title: z.string().trim().min(1).max(100),
            description: z.string().trim().max(300).default(""),
          })
        )
        .max(12),
    }),
  }),
  z.object({
    id: z.string().min(1).max(64),
    type: z.literal("content"),
    props: z.object({
      heading: z.string().trim().max(160).default(""),
      body: z.string().trim().max(8000).default(""),
      imageUrl: SafeImgSchema.default(""),
      imageAlt: z.string().trim().max(200).default(""),
      imagePosition: z.enum(["left", "right"]).default("right"),
    }),
  }),
  z.object({
    id: z.string().min(1).max(64),
    type: z.literal("cta"),
    props: z.object({
      title: z.string().trim().min(1).max(160),
      body: z.string().trim().max(400).default(""),
      buttonText: z.string().trim().min(1).max(80),
      buttonLink: SafeLinkSchema.refine((v) => v !== "" && sanitizeHref(v) !== null, {
        message: "CTA button requires a valid safe destination link.",
      }),
    }),
  }),
  z.object({
    id: z.string().min(1).max(64),
    type: z.literal("image"),
    props: z.object({
      imageUrl: SafeImgSchema.refine((v) => v !== "", { message: "Image URL is required." }),
      imageAlt: z.string().trim().min(1, "Alt text is required for accessibility.").max(200),
      caption: z.string().trim().max(300).default(""),
    }),
  }),
  z.object({
    id: z.string().min(1).max(64),
    type: z.literal("gallery"),
    props: z.object({
      heading: z.string().trim().max(140).default(""),
      items: z
        .array(
          z.object({
            imageUrl: SafeImgSchema.refine((v) => v !== ""),
            imageAlt: z.string().trim().min(1).max(200),
            caption: z.string().trim().max(240).default(""),
          })
        )
        .max(24),
    }),
  }),
  z.object({
    id: z.string().min(1).max(64),
    type: z.literal("faq"),
    props: z.object({
      heading: z.string().trim().max(140).default("Frequently asked questions"),
      items: z
        .array(
          z.object({
            question: z.string().trim().min(1).max(240),
            answer: z.string().trim().min(1).max(1500),
          })
        )
        .max(30),
    }),
  }),
  z.object({
    id: z.string().min(1).max(64),
    type: z.literal("document"),
    props: z.object({
      heading: z.string().trim().max(140).default("Documents"),
      items: z
        .array(
          z.object({
            title: z.string().trim().min(1).max(160),
            url: SafeLinkSchema.refine((v) => v !== "" && sanitizeHref(v) !== null),
            meta: z.string().trim().max(100).default(""),
          })
        )
        .max(20),
    }),
  }),
]);

export type CmsBlock = z.infer<typeof CmsBlockSchema>;
export const CmsBlocksArraySchema = z.array(CmsBlockSchema).max(40);

export function validateSlug(slug: string): { ok: true; slug: string } | { ok: false; message: string } {
  const clean = slug.trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{0,78}[a-z0-9]?$/.test(clean)) {
    return { ok: false, message: "Page address may only use lowercase letters, numbers, and hyphens." };
  }
  if (RESERVED_SLUGS.has(clean)) {
    return { ok: false, message: `"/` + clean + `" is reserved for a built-in school page.` };
  }
  return { ok: true, slug: clean };
}
