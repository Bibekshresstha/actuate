/**
 * Turns the hand-written demo catalog (data/catalog.json) into the Liquid-shaped catalog
 * the runner renders. The JSON lists options once and price adders per option value;
 * this expands every variant, gives everything stable ids and links variant images.
 */
import type { Catalog, CatalogCollection, CatalogImage, CatalogMetafields, CatalogProduct, CatalogVariant } from './types.js';

export type AuthoredImage = { name: string; alt: string; match?: Record<string, string> };

export type AuthoredProduct = {
  handle: string;
  title: string;
  type: string;
  tags: string[];
  description_html: string;
  collections: string[];
  options?: Array<{ name: string; values: string[] }>;
  /** Cents. */
  price: number;
  compare_at_price?: number;
  /** Cents added per option value, e.g. { "Keycaps": { "Signal": 1000 } }. */
  adders?: Record<string, Record<string, number>>;
  /** Option value tuples (in option order) that are sold out. */
  sold_out?: string[][];
  images: AuthoredImage[];
  model?: { name: string; alt: string; poster: string };
  metafields: CatalogMetafields;
  created_at: string;
};

export type AuthoredCatalog = {
  shop: Catalog['shop'];
  collections: Array<{ handle: string; title: string; description_html: string; image?: string; products?: string[] }>;
  products: AuthoredProduct[];
};

/** Product photos are 4:3 renders unless media/renders/manifest.json says otherwise. */
export const IMAGE_WIDTH = 1600;
export const IMAGE_HEIGHT = 1200;
export const imageSrc = (name: string) => `/cdn/shop/files/${name}.webp`;
export const modelSrc = (name: string) => `/cdn/shop/3d/${name}.glb`;

function cartesian(options: Array<{ values: string[] }>): string[][] {
  return options.reduce<string[][]>((rows, option) => rows.flatMap((row) => option.values.map((value) => [...row, value])), [[]]);
}

function image(id: number, authored: AuthoredImage, manifest: RenderManifest): CatalogImage {
  const size = manifest[authored.name];
  return { id, src: imageSrc(authored.name), width: size?.width ?? IMAGE_WIDTH, height: size?.height ?? IMAGE_HEIGHT, alt: authored.alt };
}

export function expandProduct(
  product: AuthoredProduct,
  index: number,
  modelSizes: Record<string, number> = {},
  manifest: RenderManifest = {},
): CatalogProduct {
  const id = 9_100_000 + index * 100;
  const options = product.options?.length ? product.options : [{ name: 'Title', values: ['Default Title'] }];
  const images = product.images.map((entry, i) => image(3_200_000 + index * 100 + i, entry, manifest));
  const variants: CatalogVariant[] = cartesian(options).map((values, i) => {
    const price =
      product.price +
      values.reduce((sum, value, position) => sum + (product.adders?.[options[position].name]?.[value] ?? 0), 0);
    const match = product.images.findIndex(
      (entry) => entry.match && Object.entries(entry.match).every(([name, value]) => values[options.findIndex((o) => o.name === name)] === value),
    );
    const soldOut = product.sold_out?.some((tuple) => tuple.every((value, position) => values[position] === value)) ?? false;
    return {
      id: 41_000_000 + index * 1000 + i,
      title: values.join(' / '),
      sku: `TW-${product.handle.toUpperCase().replace(/[^A-Z0-9]+/g, '').slice(0, 8)}-${String(i + 1).padStart(2, '0')}`,
      available: !soldOut,
      price,
      compare_at_price: product.compare_at_price ? product.compare_at_price + (price - product.price) : null,
      options: values,
      image_id: match >= 0 ? images[match].id : null,
    };
  });
  const posterIndex = product.model ? product.images.findIndex((entry) => entry.name === product.model?.poster) : -1;
  const models =
    product.model && posterIndex >= 0
      ? [
          {
            id: 5_100_000 + index,
            src: modelSrc(product.model.name),
            alt: product.model.alt,
            size: modelSizes[product.model.name] ?? 0,
            preview: images[posterIndex],
          },
        ]
      : [];
  return {
    id,
    handle: product.handle,
    title: product.title,
    vendor: 'Tilde Works',
    type: product.type,
    tags: product.tags,
    description_html: product.description_html,
    url: `/products/${product.handle}`,
    available: variants.some((variant) => variant.available),
    options: options.map((option) => ({ name: option.name, values: option.values })),
    variants,
    images,
    models,
    collections: product.collections,
    created_at: product.created_at,
    metafields: product.metafields,
  };
}

/** media/renders/manifest.json: every render's pixel size. */
export type RenderManifest = Record<string, { width: number; height: number; alt?: string }>;

export function buildCatalog(
  authored: AuthoredCatalog,
  fetchedAt: string,
  modelSizes: Record<string, number> = {},
  manifest: RenderManifest = {},
): Catalog {
  const products = authored.products.map((product, index) => expandProduct(product, index, modelSizes, manifest));
  const byHandle = new Map(products.map((product) => [product.handle, product]));
  const collections: CatalogCollection[] = authored.collections.map((collection, index) => {
    const members = collection.products ?? products.filter((product) => product.collections.includes(collection.handle)).map((p) => p.handle);
    const cover = collection.image ? byHandle.get(members[0])?.images.find((img) => img.src === imageSrc(collection.image!)) : undefined;
    return {
      id: 4_400_000 + index,
      handle: collection.handle,
      title: collection.title,
      description_html: collection.description_html,
      url: `/collections/${collection.handle}`,
      image: cover ?? (collection.image ? { id: 4_500_000 + index, src: imageSrc(collection.image), width: manifest[collection.image]?.width ?? IMAGE_WIDTH, height: manifest[collection.image]?.height ?? IMAGE_HEIGHT, alt: collection.title } : null),
      products: members,
    };
  });
  const files: Record<string, CatalogImage> = {};
  Object.entries(manifest).forEach(([name, size], index) => {
    files[name] = { id: 4_600_000 + index, src: imageSrc(name), width: size.width, height: size.height, alt: size.alt ?? '' };
  });
  return { shop: authored.shop, products, collections, files, fetchedAt, source: 'snapshot' };
}
