import { Drop } from 'liquidjs';
import type { CatalogImage, CatalogModel } from '../catalog/types.js';

/** Liquid `image` (and image `media`) object. Outputs its URL, like Shopify's image drop. */
export class ImageDrop extends Drop {
  readonly id: number | null;
  readonly src: string;
  readonly width: number;
  readonly height: number;
  readonly alt: string;
  readonly aspect_ratio: number;
  readonly media_type = 'image';
  readonly position: number;
  readonly presentation = { focal_point: '50.0% 50.0%' };

  constructor(image: CatalogImage, position = 1) {
    super();
    this.id = image.id;
    this.src = image.src;
    this.width = image.width;
    this.height = image.height;
    this.alt = image.alt;
    this.position = position;
    this.aspect_ratio = image.height > 0 ? Number((image.width / image.height).toFixed(4)) : 1;
  }

  #preview?: ImageDrop;

  /** Media objects expose their image as preview_image. Shopify leaves that image's id blank (its
      products.js JSON has none either), so the preview here is a copy without one. */
  get preview_image(): ImageDrop {
    if (this.id === null) return this;
    this.#preview ??= Object.assign(Object.create(ImageDrop.prototype) as ImageDrop, { ...this, id: null });
    return this.#preview;
  }

  override valueOf(): string {
    return this.src;
  }

  toJSON() {
    return { id: this.id, src: this.src, width: this.width, height: this.height, alt: this.alt, aspect_ratio: this.aspect_ratio };
  }
}

/** Liquid `model` media: a GLB with its preview image, rendered with model_viewer_tag. */
export class ModelDrop extends Drop {
  readonly id: number;
  readonly alt: string;
  readonly media_type = 'model';
  readonly position: number;
  readonly preview_image: ImageDrop;
  readonly aspect_ratio: number;
  readonly sources: Array<{ format: string; mime_type: string; url: string }>;

  constructor(model: CatalogModel, position: number) {
    super();
    this.id = model.id;
    this.alt = model.alt;
    this.position = position;
    // Shopify renders its own preview of the model and gives it the model's alt, not a photo's.
    this.preview_image = new ImageDrop({ ...model.preview, alt: model.alt }, position).preview_image;
    this.aspect_ratio = this.preview_image.aspect_ratio;
    this.sources = [{ format: 'glb', mime_type: 'model/gltf-binary', url: model.src }];
  }

  override valueOf(): string {
    return this.preview_image.src;
  }

  toJSON() {
    const preview = this.preview_image;
    return {
      id: this.id,
      alt: this.alt,
      media_type: this.media_type,
      position: this.position,
      preview_image: { aspect_ratio: preview.aspect_ratio, height: preview.height, width: preview.width, src: preview.src },
      sources: this.sources,
    };
  }
}

export type ImageUrlInfo = { image: ImageDrop | null; width: number | null; height: number | null; crop: string | null; host?: string | null };

/** What `image_url` returns: a URL that still knows its image, so `image_tag` can size it. */
export class ImageUrlDrop extends Drop {
  constructor(
    readonly url: string,
    readonly info: ImageUrlInfo,
  ) {
    super();
  }

  override valueOf(): string {
    return this.url;
  }

  toJSON() {
    return this.url;
  }
}

function clamp255(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value)));
}

export function parseHex(input: string): { r: number; g: number; b: number; a: number } | null {
  const hex = input.trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(hex)) {
    return { r: parseInt(hex[0] + hex[0], 16), g: parseInt(hex[1] + hex[1], 16), b: parseInt(hex[2] + hex[2], 16), a: 1 };
  }
  if (/^[0-9a-f]{6}([0-9a-f]{2})?$/i.test(hex)) {
    return {
      r: parseInt(hex.slice(0, 2), 16),
      g: parseInt(hex.slice(2, 4), 16),
      b: parseInt(hex.slice(4, 6), 16),
      a: hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1,
    };
  }
  const rgb = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:[\s,/]+([\d.]+))?\s*\)$/i.exec(input.trim());
  if (rgb) return { r: +rgb[1], g: +rgb[2], b: +rgb[3], a: rgb[4] === undefined ? 1 : +rgb[4] };
  return null;
}

export function toHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((part) => clamp255(part).toString(16).padStart(2, '0')).join('')}`;
}

/** Liquid `color` object: prints as hex, exposes channels like Shopify. */
export class ColorDrop extends Drop {
  readonly red: number;
  readonly green: number;
  readonly blue: number;
  readonly alpha: number;
  readonly hex: string;

  constructor(value: string) {
    super();
    const parsed = parseHex(value) ?? { r: 0, g: 0, b: 0, a: 1 };
    this.red = parsed.r;
    this.green = parsed.g;
    this.blue = parsed.b;
    this.alpha = parsed.a;
    this.hex = toHex(parsed.r, parsed.g, parsed.b);
  }

  get rgb(): string {
    return `${this.red} ${this.green} ${this.blue}`;
  }

  get rgba(): string {
    return `${this.red} ${this.green} ${this.blue} / ${Number(this.alpha.toFixed(2))}`;
  }

  /** Relative luminance-based brightness, 0-255, like Shopify's color_brightness. */
  get brightness(): number {
    return (this.red * 299 + this.green * 587 + this.blue * 114) / 1000;
  }

  override valueOf(): string {
    return this.alpha < 1 ? `rgba(${this.red}, ${this.green}, ${this.blue}, ${Number(this.alpha.toFixed(2))})` : this.hex;
  }

  toJSON() {
    return this.valueOf();
  }
}

/** Liquid `color_scheme` object. Outputs its id, so `color-{{ scheme }}` works. */
export class ColorSchemeDrop extends Drop {
  readonly settings: Record<string, ColorDrop | string>;

  constructor(
    readonly id: string,
    raw: Record<string, string>,
  ) {
    super();
    this.settings = Object.fromEntries(
      Object.entries(raw).map(([key, value]) => [key, parseHex(value) ? new ColorDrop(value) : value]),
    );
  }

  override valueOf(): string {
    return this.id;
  }

  toJSON() {
    return this.id;
  }
}
