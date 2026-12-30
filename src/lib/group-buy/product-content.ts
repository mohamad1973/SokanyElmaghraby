/** جاليري ووصف مصوّر وجدول مواصفات لأصناف توليانو المستقلة. آمن للاستخدام في المتصفح والسيرفر. */

export const MAX_GALLERY_IMAGES = 5;
export const MAX_DESCRIPTION_IMAGES = 10;
export const MAX_DESCRIPTION_LENGTH = 10000;
export const MAX_SPEC_ROWS = 20;
const MAX_SPEC_LABEL = 80;
const MAX_SPEC_VALUE = 300;
const MAX_URL_LENGTH = 1000;

export type ProductSpec = { label: string; value: string };

export type DescriptionBlock = { type: "text"; text: string } | { type: "image"; url: string };

export type ProductContent = {
  gallery: string[];
  descriptionBlocks: DescriptionBlock[];
  specs: ProductSpec[];
};

export type ProductContentInput = {
  gallery?: unknown;
  descriptionBlocks?: unknown;
  specs?: unknown;
};

export type StoredProductContent = {
  productDescription?: string | null;
  galleryJson?: string | null;
  descriptionHtml?: string | null;
  specsJson?: string | null;
};

export function emptyProductContent(): ProductContent {
  return { gallery: [], descriptionBlocks: [{ type: "text", text: "" }], specs: [] };
}

/** يرجّع رابط صورة صالحاً، ويحوّل صور قاعدة توليانو لمسار نسبي. */
export function normalizeContentImageUrl(value: unknown) {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw || raw.length > MAX_URL_LENGTH) return "";
  if (/^\/api\/media\/\d+$/.test(raw)) return raw;
  try {
    const url = new URL(raw);
    if (url.protocol !== "http:" && url.protocol !== "https:") return "";
    if (/^\/api\/media\/\d+$/.test(url.pathname)) return url.pathname;
    return url.href.length <= MAX_URL_LENGTH ? url.href : "";
  } catch {
    return "";
  }
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function unescapeHtml(value: string) {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");
}

export function descriptionBlocksToHtml(blocks: DescriptionBlock[], alt = "") {
  return blocks
    .map((block) =>
      block.type === "image"
        ? `<img src="${escapeHtml(block.url)}" alt="${escapeHtml(alt)}" loading="lazy">`
        : `<p>${escapeHtml(block.text).replace(/\r?\n/g, "<br>")}</p>`,
    )
    .join("");
}

/** يقرأ فقط الشكل الذي يولّده السيرفر، ويتجاهل أي وسوم أخرى. */
export function descriptionHtmlToBlocks(html?: string | null): DescriptionBlock[] {
  const blocks: DescriptionBlock[] = [];
  const pattern = /<p>([\s\S]*?)<\/p>|<img src="([^"]*)"[^>]*>/g;
  const source = String(html || "");
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(source))) {
    if (match[2] !== undefined) {
      const url = normalizeContentImageUrl(unescapeHtml(match[2]));
      if (url) blocks.push({ type: "image", url });
      continue;
    }
    const text = unescapeHtml(
      (match[1] || "").replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]*>/g, ""),
    ).trim();
    if (text) blocks.push({ type: "text", text });
  }
  return blocks;
}

export function descriptionBlocksToText(blocks: DescriptionBlock[]) {
  return blocks
    .filter((block): block is { type: "text"; text: string } => block.type === "text")
    .map((block) => block.text.trim())
    .filter(Boolean)
    .join("\n\n");
}

function parseJsonArray(raw?: string | null): unknown[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function cleanText(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

export function readGallery(raw?: string | null) {
  const urls = parseJsonArray(raw).map(normalizeContentImageUrl).filter(Boolean);
  return Array.from(new Set(urls)).slice(0, MAX_GALLERY_IMAGES);
}

export function readSpecs(raw?: string | null): ProductSpec[] {
  return parseJsonArray(raw)
    .map((row) => {
      const spec = (row || {}) as Partial<ProductSpec>;
      return { label: cleanText(spec.label), value: cleanText(spec.value) };
    })
    .filter((spec) => spec.label && spec.value)
    .slice(0, MAX_SPEC_ROWS);
}

export function readProductContent(stored: StoredProductContent): ProductContent {
  const blocks = descriptionHtmlToBlocks(stored.descriptionHtml);
  const plain = cleanText(stored.productDescription);
  return {
    gallery: readGallery(stored.galleryJson),
    descriptionBlocks: blocks.length ? blocks : plain ? [{ type: "text", text: plain }] : [],
    specs: readSpecs(stored.specsJson),
  };
}

/** نسخة جاهزة للتحرير: تبدأ دائماً بفقرة نصية. */
export function editableProductContent(stored: StoredProductContent): ProductContent {
  const content = readProductContent(stored);
  return content.descriptionBlocks.length
    ? content
    : { ...content, descriptionBlocks: [{ type: "text", text: "" }] };
}

export function safeDescriptionHtml(stored: StoredProductContent, alt = "") {
  return descriptionBlocksToHtml(descriptionHtmlToBlocks(stored.descriptionHtml), alt);
}

export function specsToAttributes(specs: ProductSpec[]) {
  return Object.fromEntries(specs.map((spec) => [spec.label, spec.value])) as Record<string, string>;
}

function parseGallery(input: unknown, mainImage?: string | null) {
  if (!Array.isArray(input)) throw new Error("صور الجاليري غير صالحة.");
  const main = normalizeContentImageUrl(mainImage);
  const urls: string[] = [];
  for (const item of input) {
    if (!cleanText(item)) continue;
    const url = normalizeContentImageUrl(item);
    if (!url) throw new Error("أحد روابط صور الجاليري غير صالح.");
    if (url !== main && !urls.includes(url)) urls.push(url);
  }
  if (urls.length > MAX_GALLERY_IMAGES) {
    throw new Error(`الحد الأقصى ${MAX_GALLERY_IMAGES} صور إضافية في الجاليري.`);
  }
  return urls;
}

function parseBlocks(input: unknown) {
  if (!Array.isArray(input)) throw new Error("محتوى الوصف غير صالح.");
  const blocks: DescriptionBlock[] = [];
  let images = 0;
  let length = 0;
  for (const item of input) {
    const block = (item || {}) as { type?: unknown; text?: unknown; url?: unknown };
    if (block.type === "image") {
      const url = normalizeContentImageUrl(block.url);
      if (!url) throw new Error("أحد روابط صور الوصف غير صالح.");
      images += 1;
      blocks.push({ type: "image", url });
    } else if (block.type === "text") {
      const text = cleanText(block.text).replace(/\r\n/g, "\n");
      if (!text) continue;
      length += text.length;
      const previous = blocks[blocks.length - 1];
      if (previous?.type === "text") {
        previous.text = `${previous.text}\n\n${text}`;
      } else {
        blocks.push({ type: "text", text });
      }
    }
  }
  if (images > MAX_DESCRIPTION_IMAGES) {
    throw new Error(`الحد الأقصى ${MAX_DESCRIPTION_IMAGES} صور في الوصف.`);
  }
  if (length > MAX_DESCRIPTION_LENGTH) {
    throw new Error(`الوصف طويل جداً. الحد الأقصى ${MAX_DESCRIPTION_LENGTH} حرف.`);
  }
  return blocks;
}

function parseSpecs(input: unknown): ProductSpec[] {
  if (!Array.isArray(input)) throw new Error("جدول المواصفات غير صالح.");
  const specs: ProductSpec[] = [];
  const seen = new Set<string>();
  for (const item of input) {
    const row = (item || {}) as { label?: unknown; value?: unknown };
    const label = cleanText(row.label);
    const value = cleanText(row.value);
    if (!label && !value) continue;
    if (!label || !value) throw new Error("أكمل اسم البيان والقيمة في كل صف بجدول المواصفات.");
    if (label.length > MAX_SPEC_LABEL || value.length > MAX_SPEC_VALUE) {
      throw new Error(`صف «${label.slice(0, 30)}» في جدول المواصفات طويل جداً.`);
    }
    const key = label.toLowerCase();
    if (seen.has(key)) throw new Error(`البيان «${label}» مكرر في جدول المواصفات.`);
    seen.add(key);
    specs.push({ label, value });
  }
  if (specs.length > MAX_SPEC_ROWS) {
    throw new Error(`الحد الأقصى ${MAX_SPEC_ROWS} صفاً في جدول المواصفات.`);
  }
  return specs;
}

/** يتحقق من الحقول المرسلة فقط، فالحقول الغائبة تبقى كما هي عند التعديل. */
export function parseProductContent(
  input: ProductContentInput | null | undefined,
  context: { productName: string; mainImage?: string | null },
) {
  const fields: {
    galleryJson?: string | null;
    descriptionHtml?: string | null;
    productDescription?: string;
    specsJson?: string | null;
  } = {};
  if (!input) return fields;

  if (input.gallery !== undefined) {
    const gallery = parseGallery(input.gallery, context.mainImage);
    fields.galleryJson = gallery.length ? JSON.stringify(gallery) : null;
  }
  if (input.descriptionBlocks !== undefined) {
    const blocks = parseBlocks(input.descriptionBlocks);
    fields.descriptionHtml = blocks.length ? descriptionBlocksToHtml(blocks, context.productName) : null;
    fields.productDescription = descriptionBlocksToText(blocks);
  }
  if (input.specs !== undefined) {
    const specs = parseSpecs(input.specs);
    fields.specsJson = specs.length ? JSON.stringify(specs) : null;
  }
  return fields;
}
